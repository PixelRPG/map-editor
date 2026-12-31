#!/usr/bin/env node
/**
 * Runs the display suites (`src/test.display.mts`) in the parts they declare
 * (see `test-parts.mjs`), and fails when a test left itself out: without a
 * display they skip, and for a long time CI was green with 39 of them never run.
 *
 * Two ways:
 *
 * - `node scripts/run-display-tests.mjs` from the workspace root: the parts of
 *   both packages side by side, each on a screen of its own (`with-display.sh`,
 *   or the command in `PIXELRPG_DISPLAY`). Outside CI and without labwc: as below.
 * - `--here` from a package: its parts one after the other on the display that
 *   is there, because parts side by side would take the focus from each other.
 *   Without a display its tests skip.
 *
 * Each package is built once, and each part has settings and games of its own
 * (`test-home.mjs`). Output goes to `dist/test-logs/display-<part>.log`; the
 * failures are printed at the end, and the tests that are half way to their limit.
 */
import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs'
import { basename, delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { claim } from './one-run.mjs'
import { annotate, failureLines, ignoredTests, outOfTime, passedTests, TestTimes, warnOfLimit } from './test-output.mjs'
import { packagesWithTests, RUN_LIMIT, readParts, runTasks, shareOfLimit } from './test-parts.mjs'

const SCRIPTS = dirname(fileURLToPath(import.meta.url))
const ROOT = join(SCRIPTS, '..')
const ENTRY = 'src/test.display.mts'
const OUT = 'dist/display'
const isHere = process.argv.includes('--here')
const PACKAGES = isHere ? [process.cwd()] : packagesWithTests(ENTRY).map((folder) => join(ROOT, folder))
const hasScreens = Boolean(process.env.PIXELRPG_DISPLAY || process.env.CI || isInstalled('labwc'))
/** The parts share the display that is there. */
const isShared = isHere || !hasScreens
if (!isHere && isShared) console.log('No labwc here: the display tests run one after the other on your own display.')
const SCREEN = isShared ? [] : [process.env.PIXELRPG_DISPLAY ?? join(SCRIPTS, 'with-display.sh')]

/** Tests that cannot run on CI's display: the name `it.skip` prints → why not. */
const MAY_BE_IGNORED = new Map([])

/** The part that opens a map in a window. Its screen has GL (`with-display.sh`), that of the others has none. */
const GL_PART = 'gl'

function isInstalled(program) {
  return (process.env.PATH ?? '').split(delimiter).some((folder) => existsSync(join(folder, program)))
}

/** A test that takes longer has half of what it may take behind it: the next slow computer makes it red. */
const SLOW_MS = Number(RUN_LIMIT.GJSIFY_TEST_TIMEOUT) / 2

/** `hear` gets all that is said. */
function run([command, ...args], options, hear) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.setEncoding('utf8').on('data', hear)
    child.stderr.setEncoding('utf8').on('data', hear)
    child.on('error', (error) => resolve(error.message))
    child.on('close', (code, signal) => resolve(signal ?? code))
  })
}

/** What is wrong with a finished run, or nothing. */
function problemsOf(status, lines) {
  const { names, count } = ignoredTests(lines)
  if (status !== 0 || (passedTests(lines) === 0 && !(isShared && count > 0))) return failureLines(lines)
  if (isShared) return []
  const problems = names.filter((name) => !MAY_BE_IGNORED.has(name)).map((name) => `✖ ignored: ${name}`)
  // `on('…')` stands down without a name.
  if (count !== names.length) problems.push(`✖ ${count} ignored, but only ${names.length} said which`)
  if (problems.length > 0)
    problems.push('Make them run here, or give the reason in MAY_BE_IGNORED (scripts/run-display-tests.mjs).')
  return problems
}

/** Seconds since `start`. */
const since = (start) => ((Date.now() - start) / 1000).toFixed(1)

async function runLogged(command, dir, log, env = {}) {
  mkdirSync(dirname(log), { recursive: true })
  const file = openSync(log, 'w')
  const times = new TestTimes()
  const status = await run(command, { cwd: dir, env: { ...process.env, ...env } }, (said) => {
    writeSync(file, said)
    times.hear(stripVTControlCharacters(said))
  })
  closeSync(file)
  return { status, slow: times.over(SLOW_MS), lines: stripVTControlCharacters(readFileSync(log, 'utf8')).split('\n') }
}

/** Builds the display suites of a package; its parts come next. */
async function build({ dir, parts }) {
  const start = Date.now()
  const log = join(dir, 'dist/test-logs/display-build.log')
  const command = ['gjsify', 'build', ENTRY, '--app', 'gjs', '--outfile', `${OUT}/test.gjs.mjs`]
  const { status, lines } = await runLogged(command, dir, log)
  console.log(`${status === 0 ? '✔' : '✗'} ${basename(dir)} built after ${since(start)} s`)
  if (status === 0) return parts.map((part) => () => runPart({ dir, part }))
  results.push({ dir, name: `${basename(dir)}: build`, log, problems: lines.slice(-40), tests: 0, ignored: 0 })
  return []
}

async function runPart({ dir, part }) {
  const start = Date.now()
  const log = join(dir, 'dist/test-logs', `display-${part}.log`)
  // GTK keeps the names a screen reader would get, for the spec that asks for them. After the
  // command that makes the screen, which may turn them off.
  const names = ['env', 'GTK_A11Y=test']
  const test = [...names, 'gjsify', 'test', '--no-build', '--runtime', 'gjs', '--entry', ENTRY, '--outdir', OUT]
  const env = { ...RUN_LIMIT, PIXELRPG_TEST_PART: part, ...(part === GL_PART && { PIXELRPG_DISPLAY_GL: '1' }) }
  const { status, lines, slow } = await runLogged([...SCREEN, ...test], dir, log, env)
  const result = {
    dir,
    name: `${basename(dir)}: ${part}`,
    log,
    problems: problemsOf(status, lines),
    tests: passedTests(lines),
    ignored: ignoredTests(lines).count,
    late: outOfTime(lines),
    slow,
    seconds: since(start),
  }
  console.log(`${result.problems.length === 0 ? '✔' : '✗'} ${result.name} finished after ${result.seconds} s`)
  results.push(result)
}

const packages = PACKAGES.map((dir) => {
  if (!existsSync(join(dir, ENTRY))) throw new Error(`no ${ENTRY} in ${dir}`)
  const parts = readParts(readFileSync(join(dir, ENTRY), 'utf8'))
  if (!parts?.size) throw new Error(`${dir}/${ENTRY} declares no PARTS`)
  return { dir, parts: [...parts.keys()] }
})
claim(packages.map(({ dir }) => join(dir, OUT)))
const results = []
await runTasks(
  packages.map((one) => () => build(one)),
  isShared ? 1 : undefined,
)
results.sort((a, b) => a.name.localeCompare(b.name))

for (const { name, log, problems, late } of results) {
  if (problems.length === 0) continue
  console.log(`\n── ${name} (${log}) ──\n${problems.join('\n')}`)
  annotate(`display ${name}`, late, problems)
  // Not `process.exit`: a pipe is written to later, and it would drop what is still waiting.
  process.exitCode = 1
}

console.log('\nDisplay tests by part:')
for (const { name, problems, tests, ignored, late, seconds } of results) {
  const share = seconds ? shareOfLimit(seconds).said : ''
  const outcome = late ?? (seconds ? `${tests} passed, ${ignored} ignored, ${share} (${seconds} s)` : 'FAILED')
  console.log(`  ${problems.length === 0 ? '✔' : '✗'} ${name}: ${outcome}`)
}
for (const { dir } of packages) {
  const own = results.filter((result) => result.dir === dir)
  const sum = (key) => own.reduce((total, one) => total + one[key], 0)
  console.log(`  ${basename(dir)}: ${sum('tests')} passed, ${sum('ignored')} ignored in all`)
}
warnOfLimit(
  results
    .filter(({ problems }) => problems.length === 0)
    .map(({ name, seconds }) => ({ title: `display ${name}`, seconds })),
)
const slow = results.flatMap(({ name, slow = [] }) => slow.map((one) => ({ ...one, part: name })))
if (slow.length > 0) {
  console.log(
    `\nTook over ${SLOW_MS / 1000} s, which is half of what most tests may take. Cut it in two or make it cheaper:`,
  )
  for (const { part, name, ms } of slow) console.log(`  ${(ms / 1000).toFixed(1)} s  ${part} › ${name}`)
}
