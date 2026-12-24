#!/usr/bin/env node
/**
 * Runs a package's `src/test.mts` in the parts it declares (see
 * `test-parts.mjs`), side by side: `@gjsify/unit` kills a whole run after
 * 120 s, and one process for everything comes close to that on a busy machine.
 *
 * Each runtime is built once; every part is its own process. Output goes to
 * `dist/test-logs/`, and only the summaries and the failures are printed, at
 * the end, where a cut-off CI log still has them.
 *
 * Run from the package directory: `node ../../scripts/run-test-parts.mjs [gjs|node]`.
 */
import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { readParts } from './test-parts.mjs'

const LOG_DIR = join('dist', 'test-logs')
/** GitHub's runner has 4 cores; more processes only slow each one down. */
const SIDE_BY_SIDE = Math.min(4, availableParallelism())
const TAIL_LINES = 60
const DETAIL_LINES = 6

const runtimes = process.argv[2] ? [process.argv[2]] : ['gjs', 'node']
const parts = readParts(readFileSync(join('src', 'test.mts'), 'utf8'))
if (!parts?.size) {
  console.error('✗ src/test.mts declares no PARTS')
  process.exit(1)
}

function gjsify(args, options) {
  return new Promise((resolve) => {
    const child = spawn('gjsify', args, options)
    child.on('error', (error) => resolve(error.message))
    child.on('close', (code, signal) => resolve(signal ?? code))
  })
}

async function runPart(runtime, part) {
  const log = join(LOG_DIR, `${runtime}-${part}.log`)
  const file = openSync(log, 'w')
  const start = Date.now()
  const status = await gjsify(['test', '--no-build', '--runtime', runtime], {
    env: { ...process.env, PIXELRPG_TEST_PART: part },
    stdio: ['ignore', file, file],
  })
  closeSync(file)
  const seconds = ((Date.now() - start) / 1000).toFixed(1)
  const lines = stripVTControlCharacters(readFileSync(log, 'utf8')).split('\n')
  const tests = Number(lines.join('\n').match(/✔ (?:\[[^\]]*\] )?(\d+) tests? passed/)?.[1] ?? 0)
  const result = { name: `${runtime} ${part}`, log, lines, tests, seconds, ok: status === 0 && tests > 0 }
  console.log(`${result.ok ? '✔' : '✗'} ${result.name} finished after ${seconds} s`)
  return result
}

/**
 * Each failed test with the start of its message, then the recap; whatever a
 * part said last if it never got to a recap.
 */
function failureLines({ lines }) {
  // `gjsify test` echoes its command line, which is thousands of characters.
  const said = lines.filter((line) => !line.startsWith('$ '))
  const recap = said.findLastIndex((line) => /^✖ .*failed tests?$/.test(line))
  if (recap < 0) return said.slice(-TAIL_LINES)
  const details = said.flatMap((line, at) => (/^\s+[❌⏱] /.test(line) ? said.slice(at, at + DETAIL_LINES) : []))
  return [...details.slice(0, TAIL_LINES), ...said.slice(recap)]
}

for (const runtime of runtimes) {
  const status = await gjsify(['build', 'src/test.mts', '--app', runtime, '--outfile', `dist/test.${runtime}.mjs`], {
    stdio: 'inherit',
  })
  if (status !== 0) {
    console.error(`✗ building the ${runtime} test bundle failed (${status})`)
    process.exit(1)
  }
}

rmSync(LOG_DIR, { recursive: true, force: true })
mkdirSync(LOG_DIR, { recursive: true })

const queue = runtimes.flatMap((runtime) => [...parts.keys()].map((part) => ({ runtime, part })))
const results = []
await Promise.all(
  Array.from({ length: SIDE_BY_SIDE }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) results.push(await runPart(job.runtime, job.part))
  }),
)
results.sort((a, b) => a.name.localeCompare(b.name))

const failed = results.filter((result) => !result.ok)
for (const result of failed) {
  console.log(`\n── ${result.name} (${result.log}) ──`)
  console.log(failureLines(result).join('\n'))
}

console.log('\nEngine tests by part:')
for (const { ok, name, tests, seconds } of results) {
  console.log(`  ${ok ? '✔' : '✗'} ${name}: ${ok ? `${tests} tests` : 'FAILED'} (${seconds} s)`)
}
for (const runtime of runtimes) {
  const sum = results.filter((r) => r.name.startsWith(`${runtime} `)).reduce((total, r) => total + r.tests, 0)
  console.log(`  ${runtime}: ${sum} tests passed in the parts that succeeded`)
}
if (failed.length > 0) {
  console.log(`\n✗ ${failed.length} of ${results.length} parts failed`)
  // Not `process.exit`: a pipe is written to later, and it would drop what is still waiting.
  process.exitCode = 1
}
