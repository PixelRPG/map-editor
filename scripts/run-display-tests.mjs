#!/usr/bin/env node
/**
 * Runs the specs that need a screen, spread over parts (see `specs.mjs`), and
 * fails when a test left itself out: without a display they skip, and for a long
 * time CI was green with 39 of them never run. One spec alone: `test-one.mjs`.
 *
 * `node scripts/run-display-tests.mjs` from the workspace root runs the parts of
 * both packages side by side, `--here` from a package its own, each on a screen of
 * its own (`with-display.sh`, or the command in `PIXELRPG_DISPLAY`). With
 * `--on-my-desktop` they run one after the other on the display that is there,
 * because parts side by side would take the focus from each other. `--share 1/2`
 * runs the parts one job of CI has, and another has the rest (`shares.mjs`).
 *
 * Each package is built once, and each part has settings and games of its own
 * (`test-home.mjs`). Output goes to `dist/test-logs/display-<part>.log`; the
 * failures are printed at the end, and the tests that are half way to their limit.
 */
import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { commandsForBuiltFiles } from './built-files.mjs'
import { claim } from './one-run.mjs'
import { grownParts, grownWords, longSpecs, longWords } from './part-times.mjs'
import { ON_DESKTOP, screens } from './screen.mjs'
import { shareAsked, sharesOf } from './shares.mjs'
import { entryFor, isGlPart, packagesWithSpecs, specsSaid, TIMES } from './specs.mjs'
import {
  annotate,
  crashLines,
  failureLines,
  ignoredTests,
  outOfTime,
  passedTests,
  specProblems,
  TestTimes,
  tellTimes,
} from './test-output.mjs'
import { RUN_LIMIT, runTasks, shareOfLimit } from './test-parts.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = 'dist/display'
const isHere = process.argv.includes('--here')
const share = shareAsked(process.argv)
/** Folder → its parts that run here; all of them where nobody says. */
const SHARE = share && sharesOf(share.of)[share.number - 1]
const FOLDERS = SHARE ? [...SHARE.keys()] : packagesWithSpecs('display')
const PACKAGES = isHere ? [process.cwd()] : FOLDERS.map((folder) => join(ROOT, folder))
/** The parts share the display that is there. */
const isShared = process.argv.includes(`--${ON_DESKTOP}`)
const screenFor = screens(isShared)

/** Tests that cannot run on CI's display: the name `it.skip` prints → why not. */
const MAY_BE_IGNORED = new Map([
  ['needs a running Avahi daemon', 'the container of CI has no system bus; it runs at a desk'],
])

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
async function build({ dir, entry, parts }) {
  const start = Date.now()
  const log = join(dir, 'dist/test-logs/display-build.log')
  const command = ['gjsify', 'build', entry, '--app', 'gjs', '--outfile', `${OUT}/test.gjs.mjs`]
  let { status, lines } = { status: 0, lines: [] }
  for (const one of [...commandsForBuiltFiles(dir), command])
    if (status === 0) ({ status, lines } = await runLogged(one, dir, log))
  console.log(`${status === 0 ? '✔' : '✗'} ${basename(dir)} built after ${since(start)} s`)
  if (status === 0)
    return [...parts].map(
      ([part, specs]) =>
        () =>
          runPart({ dir, entry, part, specs }),
    )
  results.push({ dir, name: `${basename(dir)}: build`, log, problems: lines.slice(-40), tests: 0, ignored: 0 })
  return []
}

async function runPart({ dir, entry, part, specs }) {
  const start = Date.now()
  const log = join(dir, 'dist/test-logs', `display-${part}.log`)
  // GTK keeps the names a screen reader would get, for the spec that asks for them. After the
  // command that makes the screen, which may turn them off.
  const names = ['env', 'GTK_A11Y=test']
  const test = [...names, 'gjsify', 'test', '--no-build', '--runtime', 'gjs', '--entry', entry, '--outdir', OUT]
  const screen = screenFor(isGlPart(part))
  const env = { ...RUN_LIMIT, ...screen.env, PIXELRPG_TEST_PART: part }
  const { status, lines, slow } = await runLogged([...screen.command, ...test], dir, log, env)
  const result = {
    dir,
    name: `${basename(dir)}: ${part}`,
    log,
    problems: [
      ...(status === 0 ? [] : crashLines(dir, specs, lines)),
      ...problemsOf(status, lines),
      ...specProblems(dir, specs, lines, status === 0),
    ],
    lines,
    tests: passedTests(lines),
    ignored: ignoredTests(lines).count,
    late: outOfTime(lines),
    slow,
    seconds: since(start),
  }
  console.log(`${result.problems.length === 0 ? '✔' : '✗'} ${result.name} finished after ${result.seconds} s`)
  results.push(result)
}

claim(PACKAGES.map((dir) => join(dir, OUT)))
const packages = PACKAGES.map((dir) => ({ dir, ...entryFor(dir, 'display', SHARE?.get(relative(ROOT, dir))) }))
const results = []
await runTasks(
  packages.map((one) => () => build(one)),
  isShared ? 1 : undefined,
)
results.sort((a, b) => a.name.localeCompare(b.name))

// At a desk whatever else runs there takes its share, and only of some parts.
const timed = process.env.CI ? results.filter(({ problems, lines }) => lines && problems.length === 0) : []
const ran = timed.map(({ name, seconds, lines }) => ({ name, seconds, specs: [...specsSaid(lines).values()] }))
const grown = [
  ...grownParts(ran, TIMES.display).map((part) => ({ name: part.name, words: grownWords(part) })),
  ...longSpecs(ran, TIMES.display).map((spec) => ({ name: spec.name, words: [longWords(spec)] })),
]
for (const { name, words } of grown) results.find((one) => one.name === name).problems.push(...words)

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
for (const dir of PACKAGES) {
  const own = results.filter((result) => result.dir === dir)
  const sum = (key) => own.reduce((total, one) => total + one[key], 0)
  console.log(`  ${basename(dir)}: ${sum('tests')} passed, ${sum('ignored')} ignored in all`)
}
const slow = results.flatMap(({ name, slow = [] }) => slow.map((one) => ({ ...one, part: name })))
if (slow.length > 0) {
  console.log(
    `\nTook over ${SLOW_MS / 1000} s, which is half of what most tests may take. Cut it in two or make it cheaper:`,
  )
  for (const { part, name, ms } of slow) console.log(`  ${(ms / 1000).toFixed(1)} s  ${part} › ${name}`)
}
tellTimes(results)
