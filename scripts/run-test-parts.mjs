#!/usr/bin/env node
/**
 * Runs the specs of a package that need no screen, spread over parts that run
 * side by side (`specs.mjs`): one process for everything takes minutes on a busy
 * machine. A part that goes over `RUN_LIMIT` is ended, and the summary says so.
 * One spec alone: `test-one.mjs`.
 *
 * From the package directory: `node ../../scripts/run-test-parts.mjs [gjs|node]`.
 * From the root, several packages out of one queue, so that no core waits while
 * another package is bundled: `node scripts/run-test-parts.mjs packages/engine
 * apps/maker-gjs`, or `--all` for every package that has tests.
 *
 * Each runtime is built once; every part is its own process. Output goes to
 * `dist/test-logs/`, and only the summaries and the failures are printed, at
 * the end, where a cut-off CI log still has them.
 */
import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { claim } from './one-run.mjs'
import { entryFor, packagesWithSpecs } from './specs.mjs'
import {
  annotate,
  crashLines,
  failureLines,
  ignoredTests,
  outOfTime,
  passedTests,
  specProblems,
  tellTimes,
  warnOfLimit,
} from './test-output.mjs'
import { RUN_LIMIT, runTasks, shareOfLimit } from './test-parts.mjs'

const RUNTIMES = ['gjs', 'node']

const asked = process.argv.slice(2)
const runtimes = RUNTIMES.filter((runtime) => asked.includes(runtime))
const folders = asked.filter((word) => word !== '--all' && !RUNTIMES.includes(word))
const isAll = asked.includes('--all')
const packages = (isAll ? packagesWithSpecs() : folders.length > 0 ? folders : ['.']).map((folder) => {
  const dir = resolve(folder)
  // One that lives on GLib says in its own script that there is no Node for it.
  const own = join(dir, 'package.json')
  const { scripts } = existsSync(own) ? JSON.parse(readFileSync(own, 'utf8')) : {}
  const isGjsOnly = /run-test-parts\.mjs gjs$/.test(scripts?.test ?? '')
  return { dir, name: basename(dir), isGjsOnly }
})
/** Whose test it is, where there are several packages. */
const titleOf = ({ name }, what) => (packages.length > 1 ? `${name}: ${what}` : what)

/** Runs `gjsify` in `dir` and keeps what it says in `log`. */
async function gjsify(dir, args, log, env = {}) {
  const file = openSync(log, 'w')
  const start = Date.now()
  const status = await new Promise((done) => {
    const child = spawn('gjsify', args, {
      cwd: dir,
      env: { ...process.env, ...env },
      stdio: ['ignore', file, file],
    })
    child.on('error', (error) => done(error.message))
    child.on('close', (code, signal) => done(signal ?? code))
  })
  closeSync(file)
  const lines = stripVTControlCharacters(readFileSync(log, 'utf8')).split('\n')
  return { status, lines, seconds: ((Date.now() - start) / 1000).toFixed(1) }
}

const logOf = ({ dir }, name) => relative('.', join(dir, 'dist', 'test-logs', `${name}.log`))

const results = []

async function runPart(pkg, runtime, { entry, part, specs }) {
  const log = logOf(pkg, `${runtime}-${part}`)
  const env = { ...RUN_LIMIT, PIXELRPG_TEST_PART: part }
  const { status, lines, seconds } = await gjsify(
    pkg.dir,
    ['test', '--no-build', '--runtime', runtime, '--entry', entry],
    log,
    env,
  )
  const tests = passedTests(lines)
  const unheard = specProblems(pkg.dir, specs, lines, status === 0)
  const ok = status === 0 && tests > 0 && unheard.length === 0
  const title = titleOf(pkg, `${runtime} ${part}`)
  const ignored = ignoredTests(lines).count
  results.push({
    pkg,
    runtime,
    title,
    log,
    ok,
    tests,
    ignored,
    seconds,
    said: status === 0 ? unheard : [...crashLines(pkg.dir, specs, lines), ...failureLines(lines), ...unheard],
    lines,
    late: outOfTime(lines),
  })
  console.log(`${ok ? '✔' : '✗'} ${title} finished after ${seconds} s`)
}

/** Builds the tests of a package for one runtime; its parts come next. */
async function build(pkg, runtime, { entry, parts }) {
  const log = logOf(pkg, `${runtime}-build`)
  const args = ['build', entry, '--app', runtime, '--outfile', `dist/test.${runtime}.mjs`]
  const { status, lines, seconds } = await gjsify(pkg.dir, args, log)
  const title = titleOf(pkg, `${runtime} bundle`)
  console.log(`${status === 0 ? '✔' : '✗'} ${title} built after ${seconds} s`)
  if (status === 0)
    return [...parts].map(
      ([part, specs]) =>
        () =>
          runPart(pkg, runtime, { entry, part, specs }),
    )
  results.push({ pkg, runtime, title, log, ok: false, tests: 0, ignored: 0, seconds, said: lines.slice(-60) })
  return []
}

claim(packages.map(({ dir }) => join(dir, 'dist', 'test-bundles')))
for (const { dir } of packages) {
  const logs = join(dir, 'dist', 'test-logs')
  mkdirSync(logs, { recursive: true })
  // Only its own: `run-display-tests.mjs` keeps its logs here too.
  for (const file of readdirSync(logs)) {
    if (RUNTIMES.some((runtime) => file.startsWith(`${runtime}-`))) rmSync(join(logs, file))
  }
}

// GJS first, everywhere: it takes several times as long, and what is long must not come last.
const runsOn = ({ isGjsOnly }, runtime) => runtime === 'gjs' || !isGjsOnly
const wanted = runtimes.length > 0 ? runtimes : RUNTIMES
const builds = wanted.flatMap((runtime) =>
  packages
    .filter((pkg) => runsOn(pkg, runtime))
    // Written for all before the first is built: a spec that exports nothing stops the run at once.
    .map((pkg) => ({ pkg, runtime, written: entryFor(pkg.dir, runtime) })),
)
await runTasks(
  builds.map(
    ({ pkg, runtime, written }) =>
      () =>
        build(pkg, runtime, written),
  ),
)
results.sort((a, b) => a.title.localeCompare(b.title))

const failed = results.filter((result) => !result.ok)
for (const { title, log, said, late } of failed) {
  console.log(`\n── ${title} (${log}) ──`)
  console.log(said.join('\n'))
  annotate(title, late, said)
}

for (const pkg of packages) {
  const own = results.filter((result) => result.pkg === pkg)
  console.log(`\nTests of ${pkg.name} by part:`)
  for (const { ok, title, tests, ignored, late, seconds } of own) {
    const outcome = ok ? `${tests} passed, ${ignored} ignored, ${shareOfLimit(seconds).said}` : (late ?? 'FAILED')
    console.log(`  ${ok ? '✔' : '✗'} ${title}: ${outcome} (${seconds} s)`)
  }
  for (const runtime of wanted.filter((one) => runsOn(pkg, one))) {
    const good = own.filter((result) => result.runtime === runtime && result.ok)
    const sum = (key) => good.reduce((total, result) => total + result[key], 0)
    console.log(`  ${runtime}: ${sum('tests')} passed, ${sum('ignored')} ignored in the parts that succeeded`)
  }
}
warnOfLimit(results.filter((result) => result.ok))
tellTimes(results)
if (failed.length > 0) {
  console.log(`\n✗ ${failed.length} of ${results.length} parts failed`)
  // Not `process.exit`: a pipe is written to later, and it would drop what is still waiting.
  process.exitCode = 1
}
