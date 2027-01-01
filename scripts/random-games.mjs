#!/usr/bin/env node
/**
 * Plays the random games of two and more people with many seeds: those who build
 * a game together (`two-at-random.gjs.spec.ts`), and those who play "Runaway
 * Harvest" together, at one device (`harvest-at-random.spec.ts`) or over a slow
 * line (`harvest-over-a-line.spec.ts`), and those who carry things about
 * (`carry-at-random.spec.ts`), also over a bad line (`carry-over-a-line.spec.ts`).
 * A pull request takes the same few each time, so a fault that
 * only some seeds or some timings show turns somebody else's change red one day.
 *
 *     node scripts/random-games.mjs <case>[,<case>…] <first>-[<last>] [--minutes 5] [--times 1]
 *
 *     node scripts/random-games.mjs edges 1207              one game
 *     node scripts/random-games.mjs edges 1207 --times 20   the same again and again
 *     node scripts/random-games.mjs two,back 5000-          whatever fits into five minutes
 *     node scripts/random-games.mjs harvestThree 17         three who play the harvest
 *     node scripts/random-games.mjs overALineTwo 17         two devices with a slow line between them
 *     node scripts/random-games.mjs carryThree 1-200        three who carry things about
 *
 * A seed fixes what everybody does, but not to the millisecond: a fault of
 * timing needs `--times`.
 *
 * Each few games are a process, side by side, and where somebody builds one with
 * a screen of its own (`with-display.sh`, or the command in `PIXELRPG_DISPLAY`; with
 * `--on-my-desktop` one after the other on yours). A red one keeps its log in
 * `apps/maker-gjs/dist/random-games/`, and what came out goes into the summary
 * of the GitHub run when there is one.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, stripVTControlCharacters } from 'node:util'
import { claim } from './one-run.mjs'
import { ON_DESKTOP, screens } from './screen.mjs'
import { needsScreen, writeEntry } from './specs.mjs'
import { RUN_LIMIT, runJobs, SIDE_BY_SIDE } from './test-parts.mjs'

const SCRIPTS = dirname(fileURLToPath(import.meta.url))
const MAKER = join(SCRIPTS, '../apps/maker-gjs')
const LOGS = join(MAKER, 'dist/random-games')
const OUT = 'dist/random-games-app'
const ENTRY = `${OUT}/entry.mts`
/**
 * Where the games are, and how many go into one process: more save starts, fewer lose less when one hangs.
 * `limit`: where one process may take longer than `RUN_LIMIT`.
 */
const KINDS = [
  {
    folder: MAKER,
    spec: 'src/services/two-at-random.gjs.spec.ts',
    piece: 8,
  },
  {
    folder: join(SCRIPTS, '../packages/engine'),
    spec: 'src/engine/harvest-at-random.spec.ts',
    piece: 3,
  },
  {
    folder: join(SCRIPTS, '../packages/engine'),
    spec: 'src/engine/carry-at-random.spec.ts',
    piece: 10,
  },
  {
    folder: join(SCRIPTS, '../packages/engine'),
    spec: 'src/engine/carry-over-a-line.spec.ts',
    piece: 4,
  },
  {
    folder: join(SCRIPTS, '../packages/engine'),
    spec: 'src/engine/harvest-over-a-line.spec.ts',
    // Two or three whole engines, for minutes: just longer than the game itself may take.
    limit: { GJSIFY_RUN_TIMEOUT: String(11 * 60 * 1000) },
    piece: 1,
  },
]

function run(folder, [command, ...args], log, env = {}) {
  const file = openSync(log, 'w')
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: folder, env: { ...process.env, ...env }, stdio: ['ignore', file, file] })
    child.on('error', (error) => resolve(error.message))
    child.on('close', (code, signal) => resolve(signal ?? code))
  }).finally(() => closeSync(file))
}

const textOf = (log) => stripVTControlCharacters(readFileSync(log, 'utf8'))

/** Every case by its name, with the kind of game it is. */
function readCases() {
  const cases = new Map()
  for (const kind of KINDS) {
    const source = readFileSync(join(kind.folder, kind.spec), 'utf8')
    const block = source.match(/^const CASES = \{\n([\s\S]*?)^\}/m)?.[1] ?? ''
    for (const [, name] of block.matchAll(/^ {2}(\w+): /gm)) cases.set(name, kind)
  }
  return cases
}
const CASES = readCases()

function asked() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      minutes: { type: 'string', default: '5' },
      times: { type: 'string', default: '1' },
      [ON_DESKTOP]: { type: 'boolean', default: false },
    },
  })
  const [cases, seeds] = [positionals[0]?.split(',') ?? [], positionals[1]?.match(/^(\d+)(-(\d*))?$/)]
  const [minutes, times] = [Number(values.minutes), Number(values.times)]
  if (!seeds || !cases.length || !cases.every((name) => CASES.has(name)) || !(minutes > 0) || !(times > 0)) {
    console.error(`random-games.mjs <case>[,<case>…] <first>-[<last>] [--minutes 5] [--times 1] [--${ON_DESKTOP}]
cases: ${[...CASES.keys()].join(', ')}`)
    process.exit(2)
  }
  const first = Number(seeds[1])
  const last = seeds[2] ? Number(seeds[3] || Number.POSITIVE_INFINITY) : first
  return { cases, first, last, minutes, times, isOnDesktop: values[ON_DESKTOP] }
}

/** The cases in turn, so that each gets as many games when the time is over. */
function* piecesOf({ cases, first, last, times }) {
  for (let time = 1; time <= times; time++) {
    const next = new Map(cases.map((name) => [name, first]))
    while (next.size > 0) {
      for (const [name, from] of next) {
        const to = Math.min(from + CASES.get(name).piece - 1, last)
        if (to === last) next.delete(name)
        else next.set(name, to + 1)
        yield { name, from, to, time }
      }
    }
  }
}

/** What became of each game of a piece. One that was not even named hung, or the process fell over before it. */
async function play({ name, from, to, time }) {
  const log = join(LOGS, `${name}-${from}-${to}${time > 1 ? `-${time}` : ''}.log`)
  const { folder, spec, limit } = CASES.get(name)
  const test = ['gjsify', 'test', '--no-build', '--runtime', 'gjs', '--entry', ENTRY, '--outdir', OUT]
  const env = {
    ...RUN_LIMIT,
    ...limit,
    PIXELRPG_TEST_PART: spec,
    PIXELRPG_AT_RANDOM: name,
    PIXELRPG_SEEDS: `${from}-${to}`,
  }
  const status = await run(folder, [...commandFor(spec), ...test], log, env)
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
const kinds = [...new Set(order.cases.map((name) => CASES.get(name)))]
const screenFor = kinds.some(({ spec }) => needsScreen(spec)) ? screens(order.isOnDesktop) : null
const commandFor = (spec) => (needsScreen(spec) ? screenFor(false).command : [])
// Kinds of the same package are parts of one bundle, each called by its spec.
const folders = [...new Set(kinds.map(({ folder }) => folder))]
claim(folders.map((folder) => join(folder, OUT)))
rmSync(LOGS, { recursive: true, force: true })
mkdirSync(LOGS, { recursive: true })

for (const folder of folders) {
  const specs = kinds.filter((kind) => kind.folder === folder).map(({ spec }) => spec)
  const isOnScreen = specs.some(needsScreen)
  writeEntry(folder, ENTRY, isOnScreen ? 'display' : 'gjs', new Map(specs.map((spec) => [spec, [spec]])))
  const log = join(LOGS, 'build.log')
  const built = await run(folder, ['gjsify', 'build', ENTRY, '--app', 'gjs', '--outfile', `${OUT}/test.gjs.mjs`], log)
  if (built !== 0) {
    console.error(textOf(log).split('\n').slice(-40).join('\n'))
    process.exit(1)
  }
  rmSync(log)
}

const start = Date.now()
const pieces = piecesOf(order)
const games = []
// Each place takes the next piece for as long as there is time.
await runJobs(Array.from({ length: screenFor && order.isOnDesktop ? 1 : SIDE_BY_SIDE }), async () => {
  while (Date.now() - start < order.minutes * 60_000) {
    const { value } = pieces.next()
    if (!value) return
    games.push(...(await play(value)))
  }
})
report(games, order.cases, ((Date.now() - start) / 60_000).toFixed(1))
if (games.length === 0 || games.some(({ outcome }) => outcome !== 'green')) process.exitCode = 1
