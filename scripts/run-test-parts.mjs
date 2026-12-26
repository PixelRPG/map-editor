#!/usr/bin/env node
/**
 * Runs a package's `src/test.mts` in the parts it declares (see
 * `test-parts.mjs`), side by side: one process for everything takes minutes on a
 * busy machine. A part that goes over `RUN_LIMIT` is ended, and the summary says so.
 *
 * Each runtime is built once; every part is its own process. Output goes to
 * `dist/test-logs/`, and only the summaries and the failures are printed, at
 * the end, where a cut-off CI log still has them.
 *
 * Run from the package directory: `node ../../scripts/run-test-parts.mjs [gjs|node]`.
 */
import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { failureLines, ignoredTests, outOfTime, passedTests } from './test-output.mjs'
import { readParts, RUN_LIMIT, runJobs } from './test-parts.mjs'

const LOG_DIR = join('dist', 'test-logs')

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
    env: { ...process.env, ...RUN_LIMIT, PIXELRPG_TEST_PART: part },
    stdio: ['ignore', file, file],
  })
  closeSync(file)
  const seconds = ((Date.now() - start) / 1000).toFixed(1)
  const lines = stripVTControlCharacters(readFileSync(log, 'utf8')).split('\n')
  const tests = passedTests(lines)
  const ignored = ignoredTests(lines).count
  const result = { runtime, name: `${runtime} ${part}`, log, lines, tests, ignored, seconds }
  result.ok = status === 0 && tests > 0
  result.late = outOfTime(lines)
  console.log(`${result.ok ? '✔' : '✗'} ${result.name} finished after ${seconds} s`)
  return result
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

mkdirSync(LOG_DIR, { recursive: true })
// Only its own: `run-display-tests.mjs` keeps its logs here too.
for (const file of readdirSync(LOG_DIR)) {
  if (runtimes.some((runtime) => file.startsWith(`${runtime}-`))) rmSync(join(LOG_DIR, file))
}

const jobs = runtimes.flatMap((runtime) => [...parts.keys()].map((part) => ({ runtime, part })))
const results = await runJobs(jobs, ({ runtime, part }) => runPart(runtime, part))
results.sort((a, b) => a.name.localeCompare(b.name))

const failed = results.filter((result) => !result.ok)
for (const result of failed) {
  console.log(`\n── ${result.name} (${result.log}) ──`)
  console.log(failureLines(result.lines).join('\n'))
}

console.log(`\nTests of ${basename(process.cwd())} by part:`)
for (const { ok, name, tests, ignored, late, seconds } of results) {
  console.log(
    `  ${ok ? '✔' : '✗'} ${name}: ${ok ? `${tests} passed, ${ignored} ignored` : (late ?? 'FAILED')} (${seconds} s)`,
  )
}
for (const runtime of runtimes) {
  const good = results.filter((result) => result.runtime === runtime && result.ok)
  const sum = (key) => good.reduce((total, result) => total + result[key], 0)
  console.log(`  ${runtime}: ${sum('tests')} passed, ${sum('ignored')} ignored in the parts that succeeded`)
}
if (failed.length > 0) {
  console.log(`\n✗ ${failed.length} of ${results.length} parts failed`)
  // Not `process.exit`: a pipe is written to later, and it would drop what is still waiting.
  process.exitCode = 1
}
