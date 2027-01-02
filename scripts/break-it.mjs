#!/usr/bin/env node
/**
 * Breaks one place of the code after the other and says which spec notices. A
 * rule that can be taken out without a red test is held by nobody.
 *
 *     node scripts/break-it.mjs <list.json or list.mjs>
 *
 * The list is yours and is not committed; an `.mjs` has it as its default export:
 *
 *     [{ "name": "no gap ends a block", "file": "packages/engine/src/resource/building.ts",
 *        "from": "text that is there exactly once", "to": "", "specs": ["building", "sheet-building"] }]
 *
 * `specs` are those that should notice, as `test-one.mjs` takes them, and they run
 * through it. The checkout is never touched: every change is made in a copy with
 * what is in the checkout now, committed or not. Two run side by side, or as many
 * as `PIXELRPG_SIDE_BY_SIDE` says.
 *
 * Exit 0: every change was noticed. 1: one was noticed by nobody, or its run
 * failed without a red test, which proves nothing. 2: the list is wrong, or a
 * spec is not green without any change.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { copyCheckout, sourceFiles } from './checkout-copy.mjs'
import { findSpec, needsScreen, specsSaid } from './specs.mjs'
import { runJobs, SIDE_BY_SIDE } from './test-parts.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const AT_ONCE = Number(process.env.PIXELRPG_SIDE_BY_SIDE) || Math.min(2, SIDE_BY_SIDE)
const SAID_LAST = 8

function stop(message) {
  console.error(message)
  process.exit(2)
}

/** The runs that `words` need: specs of one package, and only those with a screen get one. */
function runsFor(words) {
  const runs = new Map()
  for (const { folder, spec } of words.map(findSpec)) {
    const key = `${folder} ${needsScreen(spec)}`
    runs.set(key, [...new Set([...(runs.get(key) ?? []), `${folder}/${spec}`])])
  }
  return [...runs.values()]
}

/** A change as the list has it, with its runs; throws with what is wrong with it. */
function readChange(change, sources) {
  const { file, from, to, specs } = change ?? {}
  const isText = [file, from, to].every((one) => typeof one === 'string')
  if (!isText || !Array.isArray(specs) || specs.length === 0) throw new Error('It needs file, from, to and specs.')
  if (!sources.has(file)) throw new Error(`${file} is no file of this checkout, as a path from its root.`)
  if (from === to) throw new Error('It changes nothing.')
  const times = from === '' ? 0 : readFileSync(join(ROOT, file), 'utf8').split(from).length - 1
  if (times !== 1) throw new Error(`Its "from" is ${times} times in ${file}, and has to be there exactly once.`)
  return { file, from, to, name: change.name ?? `${file}: ${from.trim().split('\n')[0]}`, runs: runsFor(specs) }
}

const children = new Set()
let isStopped = false

/** Runs `specs` in a copy and answers with the lines they said. Without `globals`, they say which they need. */
const runIn = (copy, specs, globals = 'tell') =>
  new Promise((done) => {
    if (isStopped) return
    const child = spawn(process.execPath, ['scripts/test-one.mjs', ...specs, '--globals', globals], { cwd: copy })
    const said = []
    children.add(child)
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => said.push(data))
    child.on('close', () => {
      children.delete(child)
      if (isStopped && children.size === 0) process.exit(130)
      if (!isStopped) done(stripVTControlCharacters(Buffer.concat(said).toString()).split('\n'))
    })
  })

/** What became of each spec of a run: `red`, `green`, or why neither can be said. */
function judge(specs, lines) {
  const said = specsSaid(lines)
  return specs.map((spec) => {
    const one = said.get(spec)
    if (!one) {
      const last = lines.filter((line) => line.trim() && !line.startsWith('$ ')).slice(-SAID_LAST)
      return { spec, came: 'did not get to its end', last }
    }
    if (one.failed === 0) return { spec, came: one.tests > 0 ? 'green' : 'has no test that runs here' }
    const end = lines.findIndex((line) => line.includes(one.line))
    const begin = lines.findLastIndex((line, at) => at < end && / tests, \d+ failed, /.test(line))
    const own = lines.slice(begin + 1, end)
    // On a busy machine time runs out without a fault.
    const isLate = own.some((line) => /^\s*⏱/.test(line)) && !own.some((line) => /^\s*❌/.test(line))
    return { spec, came: isLate ? 'ran out of time' : 'red' }
  })
}

function tell(name, results) {
  const isNoticed = results.some(({ came }) => came === 'red')
  const isSure = results.every(({ came }) => came === 'red' || came === 'green')
  console.log(`${isNoticed ? '✔ noticed' : isSure ? '✖ NOBODY NOTICES' : '? PROVES NOTHING'}  ${name}`)
  for (const { spec, came, last = [] } of results) {
    console.log(`    ${came.padEnd(6)} ${spec}`)
    if (!isNoticed) for (const line of last) console.log(`      | ${line.slice(0, 200)}`)
  }
  return isNoticed
}

const [list] = process.argv.slice(2)
if (!list) stop('node scripts/break-it.mjs <list.json or list.mjs>')
const path = resolve(list)
const asked = path.endsWith('.json')
  ? JSON.parse(readFileSync(path, 'utf8'))
  : (await import(pathToFileURL(path).href)).default
if (!Array.isArray(asked) || asked.length === 0) stop(`${list} has no list of changes.`)

const sources = sourceFiles()
const wrong = []
const changes = asked.flatMap((change, at) => {
  try {
    return [readChange(change, sources)]
  } catch (error) {
    wrong.push(`${at + 1}. ${change?.name ?? ''}: ${error.message}`)
    return []
  }
})
if (wrong.length > 0) stop(wrong.join('\n'))

const home = mkdtempSync(join(tmpdir(), 'break-it-'))
process.on('exit', () => rmSync(home, { recursive: true, force: true }))
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    isStopped = true
    for (const child of children) child.kill('SIGTERM')
    if (children.size === 0) process.exit(130)
  })
}
const free = Array.from({ length: Math.min(AT_ONCE, changes.length) }, (_, at) =>
  copyCheckout(join(home, String(at)), sources),
)
/** Does `job` in a copy that nobody else has meanwhile. */
const inCopy = async (job) => {
  const copy = free.pop()
  const result = await job(copy)
  free.push(copy)
  return result
}

/** What each run needs of the globals: to search for them is most of a bundle, and a change does not move them. */
const globals = new Map()
const runs = [...new Map(changes.flatMap((one) => one.runs).map((specs) => [specs.join(), specs]))]
const before = await runJobs(
  runs,
  ([key, specs]) =>
    inCopy(async (copy) => {
      const lines = await runIn(copy, specs)
      globals.set(
        key,
        lines
          .join('\n')
          .match(/converged after .* global\(s\): ([\w, ]+)/)?.[1]
          .replaceAll(' ', ''),
      )
      return judge(specs, lines)
    }),
  free.length,
)
const notGreen = before.flat().filter(({ came }) => came !== 'green')
if (notGreen.length > 0) {
  tell('without any change', notGreen)
  stop('These have to be green before anything is broken.')
}

const noticed = await runJobs(
  changes,
  ({ file, from, to, name, runs }) =>
    inCopy(async (copy) => {
      const whole = readFileSync(join(copy, file), 'utf8')
      // A word that is new in the file may be one more global.
      const isKnown = (to.match(/[\w$]+/g) ?? []).every((word) => whole.includes(word))
      writeFileSync(join(copy, file), whole.split(from).join(to))
      const results = []
      for (const specs of runs)
        results.push(...judge(specs, await runIn(copy, specs, isKnown ? globals.get(specs.join()) : undefined)))
      writeFileSync(join(copy, file), whole)
      return tell(name, results)
    }),
  free.length,
)
const held = noticed.filter(Boolean).length
console.log(`\n${held} of ${changes.length} noticed`)
process.exit(held === changes.length ? 0 : 1)
