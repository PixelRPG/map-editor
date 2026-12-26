#!/usr/bin/env node
/**
 * Plays the random games of two and more people (`two-at-random.gjs.spec.ts`)
 * with many seeds. A pull request takes the same few each time, so a fault that
 * only some seeds or some timings show turns somebody else's change red one day.
 *
 *     node scripts/random-games.mjs <case>[,<case>…] <first>-[<last>] [--minutes 5] [--times 1]
 *
 *     node scripts/random-games.mjs edges 1207              one game
 *     node scripts/random-games.mjs edges 1207 --times 20   the same again and again
 *     node scripts/random-games.mjs two,back 5000-          whatever fits into five minutes
 *
 * A seed fixes what everybody does, but not to the millisecond: a fault of
 * timing needs `--times`.
 *
 * Each few games are a process with a screen of its own (`with-display.sh`, or
 * the command in `PIXELRPG_DISPLAY`), side by side. A red one keeps its log in
 * `apps/maker-gjs/dist/random-games/`, and what came out goes into the summary
 * of the GitHub run when there is one.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, stripVTControlCharacters } from 'node:util'
import { claim } from './one-run.mjs'
import { RUN_LIMIT, runJobs, SIDE_BY_SIDE } from './test-parts.mjs'

const SCRIPTS = dirname(fileURLToPath(import.meta.url))
const MAKER = join(SCRIPTS, '../apps/maker-gjs')
const SPEC = join(MAKER, 'src/services/two-at-random.gjs.spec.ts')
const LOGS = join(MAKER, 'dist/random-games')
const ENTRY = 'src/test.display.mts'
const OUT = 'dist/random-games-app'
const SCREEN = process.env.PIXELRPG_DISPLAY ?? join(SCRIPTS, 'with-display.sh')
/** Games in one process: more save starts, fewer lose less when one hangs. */
const PIECE = 8

function run([command, ...args], log, env = {}) {
  const file = openSync(log, 'w')
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: MAKER, env: { ...process.env, ...env }, stdio: ['ignore', file, file] })
    child.on('error', (error) => resolve(error.message))
    child.on('close', (code, signal) => resolve(signal ?? code))
  }).finally(() => closeSync(file))
}

const textOf = (log) => stripVTControlCharacters(readFileSync(log, 'utf8'))

function caseNames() {
  const block = readFileSync(SPEC, 'utf8').match(/^const CASES = \{\n([\s\S]*?)^\}/m)?.[1] ?? ''
  return [...block.matchAll(/^ {2}(\w+): /gm)].map(([, name]) => name)
}

function asked() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { minutes: { type: 'string', default: '5' }, times: { type: 'string', default: '1' } },
  })
  const [cases, seeds] = [positionals[0]?.split(',') ?? [], positionals[1]?.match(/^(\d+)(-(\d*))?$/)]
  const [minutes, times] = [Number(values.minutes), Number(values.times)]
  const known = caseNames()
  if (!seeds || !cases.length || !cases.every((name) => known.includes(name)) || !(minutes > 0) || !(times > 0)) {
    console.error(`random-games.mjs <case>[,<case>…] <first>-[<last>] [--minutes 5] [--times 1]
cases: ${known.join(', ')}`)
    process.exit(2)
  }
  const first = Number(seeds[1])
  const last = seeds[2] ? Number(seeds[3] || Number.POSITIVE_INFINITY) : first
  return { cases, first, last, minutes, times }
}

/** The cases in turn, so that each gets as many games when the time is over. */
function* piecesOf({ cases, first, last, times }) {
  for (let time = 1; time <= times; time++) {
    for (let from = first; from <= last; from += PIECE) {
      for (const name of cases) yield { name, from, to: Math.min(from + PIECE - 1, last), time }
    }
  }
}

/** What became of each game of a piece. One that was not even named hung, or the process fell over before it. */
async function play({ name, from, to, time }) {
  const log = join(LOGS, `${name}-${from}-${to}${time > 1 ? `-${time}` : ''}.log`)
  const test = ['gjsify', 'test', '--no-build', '--runtime', 'gjs', '--entry', ENTRY, '--outdir', OUT]
  const env = {
    ...RUN_LIMIT,
    PIXELRPG_TEST_PART: 'atRandom',
    PIXELRPG_AT_RANDOM: name,
    PIXELRPG_SEEDS: `${from}-${to}`,
  }
  const status = await run([SCREEN, ...test], log, env)
  const text = textOf(log)
  const games = []
  for (let seed = from; seed <= to; seed++) {
    const mark = text.match(new RegExp(`([✔❌⏱]) ${name} \\(seed ${seed}\\)`))?.[1]
    games.push({ name, seed, log, outcome: { '✔': 'green', '❌': 'red', '⏱': 'too late' }[mark] ?? 'not played' })
  }
  if (status !== 0 && games.every(({ outcome }) => outcome === 'green')) games[0].outcome = `ended with ${status}`
  const bad = games.filter(({ outcome }) => outcome !== 'green')
  if (bad.length === 0) rmSync(log)
  for (const { seed, outcome } of bad) console.log(`✗ ${name} ${seed}: ${outcome} (${log})`)
  return games
}

function report(games, cases, minutes) {
  const lines = ['| case | games | not green | one in |', '| --- | --- | --- | --- |']
  for (const name of cases) {
    const own = games.filter((game) => game.name === name)
    const bad = own.filter(({ outcome }) => outcome !== 'green').length
    lines.push(`| ${name} | ${own.length} | ${bad} | ${bad ? Math.round(own.length / bad) : '–'} |`)
  }
  const bad = games.filter(({ outcome }) => outcome !== 'green')
  if (bad.length > 0) lines.push('', 'Once more, twenty times each:', '')
  const again = bad.map(
    ({ name, seed, outcome }) =>
      `- ${name} ${seed}, ${outcome}: \`node scripts/random-games.mjs ${name} ${seed} --times 20\``,
  )
  lines.push(...new Set(again))
  const text = `${lines.join('\n')}\n`
  console.log(`\n${games.length} games in ${minutes} minutes\n\n${text}`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
}

const order = asked()
claim([join(MAKER, OUT)])
rmSync(LOGS, { recursive: true, force: true })
mkdirSync(LOGS, { recursive: true })

const buildLog = join(LOGS, 'build.log')
const built = await run(['gjsify', 'build', ENTRY, '--app', 'gjs', '--outfile', `${OUT}/test.gjs.mjs`], buildLog)
if (built !== 0) {
  console.error(textOf(buildLog).split('\n').slice(-40).join('\n'))
  process.exit(1)
}
rmSync(buildLog)

const start = Date.now()
const pieces = piecesOf(order)
const games = []
// Each place takes the next piece for as long as there is time.
await runJobs(Array.from({ length: SIDE_BY_SIDE }), async () => {
  while (Date.now() - start < order.minutes * 60_000) {
    const { value } = pieces.next()
    if (!value) return
    games.push(...(await play(value)))
  }
})
report(games, order.cases, ((Date.now() - start) / 60_000).toFixed(1))
if (games.length === 0 || games.some(({ outcome }) => outcome !== 'green')) process.exitCode = 1
