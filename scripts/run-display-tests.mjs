#!/usr/bin/env node
/**
 * Runs the display suites (`src/test.display.mts`) side by side, each on a
 * screen of its own (`with-display.sh`), and fails when a test left itself out:
 * without a display they skip, and for a long time CI was green with 39 of them
 * never run.
 *
 * Output goes to `dist/test-logs/display.log` of the package; the failures are
 * printed at the end.
 *
 * Run from the workspace root: `node scripts/run-display-tests.mjs`.
 */
import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { failureLines, ignoredTests, passedTests } from './test-output.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGES = { '@pixelrpg/gjs': 'packages/gjs', '@pixelrpg/maker-gjs': 'apps/maker-gjs' }

/** Tests that cannot run on CI's display: the name `it.skip` prints → why not. */
const MAY_BE_IGNORED = new Map([])

function run(command, args, options) {
  return new Promise((resolve) => {
    const child = spawn(command, args, options)
    child.on('error', (error) => resolve(error.message))
    child.on('close', (code, signal) => resolve(signal ?? code))
  })
}

/** What is wrong with a finished run, or nothing. */
function problemsOf(status, lines) {
  if (status !== 0 || passedTests(lines) === 0) return failureLines(lines)
  const { names, count } = ignoredTests(lines)
  const problems = names.filter((name) => !MAY_BE_IGNORED.has(name)).map((name) => `✖ ignored: ${name}`)
  // `on('…')` stands down without a name.
  if (count !== names.length) problems.push(`✖ ${count} ignored, but only ${names.length} said which`)
  if (problems.length > 0)
    problems.push('Make them run here, or give the reason in MAY_BE_IGNORED (scripts/run-display-tests.mjs).')
  return problems
}

async function runSuite([name, dir]) {
  const logs = join(ROOT, dir, 'dist', 'test-logs')
  mkdirSync(logs, { recursive: true })
  const log = join(logs, 'display.log')
  const file = openSync(log, 'w')
  const start = Date.now()
  const screen = join(ROOT, 'scripts', 'with-display.sh')
  const status = await run(screen, ['gjsify', 'workspace', name, 'run', 'test:display'], {
    cwd: ROOT,
    stdio: ['ignore', file, file],
  })
  closeSync(file)
  const lines = stripVTControlCharacters(readFileSync(log, 'utf8')).split('\n')
  const problems = problemsOf(status, lines)
  const seconds = ((Date.now() - start) / 1000).toFixed(1)
  return { name, log, problems, tests: passedTests(lines), ignored: ignoredTests(lines).count, seconds }
}

const results = await Promise.all(Object.entries(PACKAGES).map(runSuite))
for (const { name, log, problems } of results) {
  if (problems.length > 0) console.log(`── ${name} (${log}) ──\n${problems.join('\n')}\n`)
}
console.log('Display tests:')
for (const { name, problems, tests, ignored, seconds } of results) {
  const isOk = problems.length === 0
  console.log(`  ${isOk ? '✔' : '✗'} ${name}: ${tests} passed, ${ignored} ignored (${seconds} s)`)
}
// Not `process.exit`: a pipe is written to later, and it would drop what is still waiting.
if (results.some(({ problems }) => problems.length > 0)) process.exitCode = 1
