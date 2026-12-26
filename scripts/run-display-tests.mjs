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
 *   or the command in `PIXELRPG_DISPLAY`).
 * - `--here` from a package: its parts one after the other on the display that
 *   is there, because parts side by side would take the focus from each other.
 *   Without a display its tests skip.
 *
 * Each package is built once, and each part has settings and games of its own. Output goes to `dist/test-logs/display-<part>.log`;
 * the failures are printed at the end.
 */
import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { failureLines, ignoredTests, outOfTime, passedTests } from './test-output.mjs'
import { readParts, RUN_LIMIT, runJobs } from './test-parts.mjs'

const SCRIPTS = dirname(fileURLToPath(import.meta.url))
const ROOT = join(SCRIPTS, '..')
const ENTRY = 'src/test.display.mts'
const OUT = 'dist/display'
const isHere = process.argv.includes('--here')
const PACKAGES = isHere ? [process.cwd()] : [join(ROOT, 'packages/gjs'), join(ROOT, 'apps/maker-gjs')]
const SCREEN = isHere ? [] : [process.env.PIXELRPG_DISPLAY ?? join(SCRIPTS, 'with-display.sh')]

/** Tests that cannot run on CI's display: the name `it.skip` prints → why not. */
const MAY_BE_IGNORED = new Map([])

function run([command, ...args], options) {
  return new Promise((resolve) => {
    const child = spawn(command, args, options)
    child.on('error', (error) => resolve(error.message))
    child.on('close', (code, signal) => resolve(signal ?? code))
  })
}

/** What is wrong with a finished run, or nothing. */
function problemsOf(status, lines) {
  const { names, count } = ignoredTests(lines)
  if (status !== 0 || (passedTests(lines) === 0 && !(isHere && count > 0))) return failureLines(lines)
  if (isHere) return []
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
  const status = await run(command, { cwd: dir, env: { ...process.env, ...env }, stdio: ['ignore', file, file] })
  closeSync(file)
  return { status, lines: stripVTControlCharacters(readFileSync(log, 'utf8')).split('\n') }
}

async function build(dir) {
  const start = Date.now()
  const log = join(dir, 'dist/test-logs/display-build.log')
  const command = ['gjsify', 'build', ENTRY, '--app', 'gjs', '--outfile', `${OUT}/test.gjs.mjs`]
  const { status, lines } = await runLogged(command, dir, log)
  console.log(`${status === 0 ? '✔' : '✗'} ${basename(dir)} built after ${since(start)} s`)
  return { name: `${basename(dir)}: build`, log, problems: status === 0 ? [] : lines.slice(-40) }
}

async function runPart({ dir, part }) {
  const start = Date.now()
  const log = join(dir, 'dist/test-logs', `display-${part}.log`)
  // GTK keeps the names a screen reader would get, for the spec that asks for them. After the
  // command that makes the screen, which may turn them off.
  const names = ['env', 'GTK_A11Y=test']
  const test = [...names, 'gjsify', 'test', '--no-build', '--runtime', 'gjs', '--entry', ENTRY, '--outdir', OUT]
  // Games and settings of its own: not those of the part beside it, nor of who runs this.
  const home = mkdtempSync(join(tmpdir(), 'display-tests-'))
  const homes = ['DATA', 'CONFIG', 'CACHE', 'STATE'].map((kind) => [`XDG_${kind}_HOME`, join(home, kind.toLowerCase())])
  const env = { ...Object.fromEntries(homes), ...RUN_LIMIT, PIXELRPG_TEST_PART: part }
  const { status, lines } = await runLogged([...SCREEN, ...test], dir, log, env)
  rmSync(home, { recursive: true, force: true })
  const result = {
    name: `${basename(dir)}: ${part}`,
    log,
    problems: problemsOf(status, lines),
    tests: passedTests(lines),
    ignored: ignoredTests(lines).count,
    late: outOfTime(lines),
    seconds: since(start),
  }
  console.log(`${result.problems.length === 0 ? '✔' : '✗'} ${result.name} finished after ${result.seconds} s`)
  return result
}

function report(results) {
  for (const { name, log, problems } of results) {
    if (problems.length > 0) console.log(`\n── ${name} (${log}) ──\n${problems.join('\n')}`)
  }
  // Not `process.exit`: a pipe is written to later, and it would drop what is still waiting.
  if (results.some(({ problems }) => problems.length > 0)) process.exitCode = 1
}

const jobs = PACKAGES.flatMap((dir) => {
  if (!existsSync(join(dir, ENTRY))) throw new Error(`no ${ENTRY} in ${dir}`)
  const parts = readParts(readFileSync(join(dir, ENTRY), 'utf8'))
  if (!parts?.size) throw new Error(`${dir}/${ENTRY} declares no PARTS`)
  return [...parts.keys()].map((part) => ({ dir, part }))
})

const builds = await runJobs(PACKAGES, build)
report(builds)
if (!process.exitCode) {
  const results = await runJobs(jobs, runPart, isHere ? 1 : undefined)
  report(results)
  console.log('\nDisplay tests by part:')
  for (const { name, problems, tests, ignored, late, seconds } of results) {
    const outcome = late ?? `${tests} passed, ${ignored} ignored`
    console.log(`  ${problems.length === 0 ? '✔' : '✗'} ${name}: ${outcome} (${seconds} s)`)
  }
  for (const dir of PACKAGES) {
    const own = results.filter(({ name }) => name.startsWith(`${basename(dir)}: `))
    const sum = (key) => own.reduce((total, one) => total + one[key], 0)
    console.log(`  ${basename(dir)}: ${sum('tests')} passed, ${sum('ignored')} ignored in all`)
  }
}
