#!/usr/bin/env node
/**
 * How a game runs on a slow phone: how long until it can be played, and what a
 * frame costs while one plays. The built page of `apps/game-browser` in a real
 * browser of the size of a phone; Chrome with a processor six times slower.
 *
 * usage: node scripts/bench/play-bench.mjs [chrome] [firefox] [example] [new] [large] [fight]
 *          [--walk 5] [--slow 6] [--page <dist folder>] [--json <file>] [--profile <folder>]
 *
 * Without a name: Chrome and all four games, in about a minute. `--page` measures
 * another build of the page, to go to and fro between two of them; the machine
 * is never alone, so one run says little.
 *
 * "work" is what the engine computes in a frame and says more than "frame", the
 * time from one to the next: a screen shows none sooner than after 16.7 ms.
 * It needs a graphics card: without one the drawing in software hides the rest.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { openChrome } from '../browser/chrome.mjs'
import { openFirefox } from '../browser/firefox.mjs'
import { stayInWindow } from '../browser/player.mjs'
import { serveGame } from '../serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const BROWSERS = { chrome: openChrome, firefox: openFirefox }
const PHONE = { width: 360, height: 640, ratio: 2, touch: true }
const WAIT_MS = 90_000
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

const { values: options, positionals: asked } = parseArgs({
  allowPositionals: true,
  options: {
    walk: { type: 'string', default: '5' },
    slow: { type: 'string', default: '6' },
    page: { type: 'string' },
    json: { type: 'string' },
    profile: { type: 'string' },
  },
})

const folder = mkdtempSync(join(tmpdir(), 'play-bench-'))

/** The game a child begins with, unchanged. */
function newGame(name = 'new') {
  const copy = join(folder, name)
  cpSync(join(ROOT, 'games/blank-starter'), copy, { recursive: true })
  return copy
}

function edit(file, change) {
  const data = JSON.parse(readFileSync(file, 'utf8'))
  change(data)
  writeFileSync(file, JSON.stringify(data))
}

/** The same with three enemies who run after a hero with many lives, and with forty things to carry. */
function fightGame() {
  const copy = newGame('fight')
  edit(join(copy, 'game-project.json'), (game) => {
    Object.assign(game.gameSystems, {
      'combat-action': { enabled: true },
      inventory: { enabled: true },
      stats: { enabled: true },
    })
    const hero = game.entityLibrary.find(({ id }) => id === game.playerActorId)
    hero.components.push({ type: 'stats', maxHp: 99 }, { type: 'hurtbox' })
    hero.components.push({ type: 'weapon', damage: 1, reachTiles: 1, swingMs: 250 })
    game.entityLibrary.push({
      id: 'enemy',
      name: 'Enemy',
      components: [
        { type: 'visual', spriteSetId: 'plum', spriteId: 0, animationId: 'idle-down' },
        { type: 'movement', tilesPerSec: 3 },
        { type: 'stats', maxHp: 99 },
        { type: 'hostile', behaviour: 'chase', aggroTiles: 32, contactDamage: 1 },
        { type: 'hurtbox' },
        { type: 'collision' },
      ],
    })
    game.items = Array.from({ length: 40 }, (_, i) => ({
      id: `thing-${i}`,
      name: `Thing number ${i + 1}`,
      kind: 'thing',
      icon: { spriteSetId: 'roguelike', spriteId: i },
    }))
  })
  edit(join(copy, 'maps/blank-scene.json'), ({ objectPlacements }) => {
    const { layerId } = objectPlacements[0]
    for (const [i, [tileX, tileY]] of [
      [6, 5],
      [14, 5],
      [10, 11],
    ].entries())
      objectPlacements.push({ id: `enemy-${i}`, layerId, tileX, tileY, defId: 'enemy' })
  })
  return copy
}

function largeGame() {
  const out = join(folder, 'large')
  const args = [join(ROOT, 'scripts/bench/make-large-map.mjs'), '--out', out, '--no-validate']
  const { status, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8' })
  if (status !== 0) throw new Error(`make-large-map.mjs: ${stderr}`)
  return out
}

/** Watches the page from its own side, since every question from here costs a frame. */
const WATCH = `(() => {
  const bench = (window.bench = { title: 0, frames: null, last: 0, said: null })
  const look = () => window.pixelrpg?.getRuntimeSnapshot()
  // Once the title page is there: before that the engine still puts its own clock together.
  const time = (clock) => {
    const { update } = clock
    clock.update = (ms) => {
      const from = performance.now()
      update.call(clock, ms)
      const to = performance.now()
      if (bench.frames && bench.last) bench.frames.push([from - bench.last, to - from])
      bench.last = from
    }
  }
  const watch = () => {
    if (!look()?.menu?.rows.includes('new-game')) {
      if (document.getElementById('wait')?.classList.contains('gone')) bench.shown ??= performance.now()
      return requestAnimationFrame(watch)
    }
    bench.title = performance.now()
    time(window.pixelrpg.excalibur.clock)
  }
  watch()
  const feet = () => {
    const { x, y } = window.pixelrpg.excalibur.currentScene?.actors.find(({ name }) => name === 'player')?.pos ?? {}
    return x === undefined ? null : x + ',' + y
  }
  bench.key = (type, code) => {
    const keyCode = { Enter: 13, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27 }[code]
    window.dispatchEvent(new KeyboardEvent(type, { code, key: code, keyCode, bubbles: true }))
  }
  bench.start = () => new Promise((done) => {
    const from = performance.now()
    const say = {}
    let place = null
    let tick = 0
    const tap = (code) => bench.key(tick++ % 8 < 4 ? 'keydown' : 'keyup', code)
    const step = () => {
      const run = look()
      if (!say.run && run && !run.menu && !run.paused) say.run = (bench.key('keyup', 'Enter'), performance.now() - from)
      const at = feet()
      // Again and again: a page that has just come overhears the first one.
      if (!say.run) tap('Enter')
      else if (run.skipOffered) tap('Escape')
      else if (run.dialogueOpen) tap('Enter')
      else {
        if (place !== null && at !== null && at !== place) {
          // Only what is down: a key that goes up alone counts as a tap.
          for (const code of window.pixelrpg.excalibur.input.keyboard.getKeys().slice()) bench.key('keyup', code)
          say.step = performance.now() - from
          return done(say)
        }
        place ??= at
        // Again and again: what was down while a text closed counts only once it has been up.
        tap('ArrowRight')
      }
      if (performance.now() - from > 60000) return done(say)
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
  return true
})()`

const count = (frames) => {
  const at = (list, part) => list.toSorted((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))]
  const mean = (list) => list.reduce((sum, ms) => sum + ms, 0) / list.length
  const slow = (list) => mean(list.toSorted((a, b) => b - a).slice(0, Math.max(1, Math.round(list.length / 20))))
  const [between, work] = [0, 1].map((i) => frames.map((frame) => frame[i]))
  return {
    frames: frames.length,
    frame: at(between, 0.5),
    slowFrame: slow(between),
    work: at(work, 0.5),
    slowWork: slow(work),
  }
}

async function until(page, what, expression) {
  const end = Date.now() + WAIT_MS
  while (!(await page.evaluate(`Boolean(${expression})`).catch(() => false))) {
    if (Date.now() > end) throw new Error(`Never came: ${what}`)
    await wait(50)
  }
}

/** What the page computes while `act` goes on, as a file for the developer tools. */
async function profiled(page, name, act) {
  if (!options.profile || !page.command) return act()
  await page.command('Profiler.enable')
  await page.command('Profiler.setSamplingInterval', { interval: 200 })
  await page.command('Profiler.start')
  await act()
  const { profile } = await page.command('Profiler.stop')
  writeFileSync(join(options.profile, `${name}.cpuprofile`), JSON.stringify(profile))
}

/** The frames while `act` goes on; `stands` where the game is meant to stand still. */
async function during(page, name, act, stands = false) {
  await page.evaluate('Boolean((window.bench.last = 0, window.bench.frames = []))')
  await profiled(page, name, act)
  if ((await page.evaluate('window.pixelrpg.getRuntimeSnapshot().paused')) !== stands)
    throw new Error(`${name}: the game ${stands ? 'goes on' : 'stands still'}`)
  return count(await page.evaluate('((list) => ((window.bench.frames = null), list))(window.bench.frames)'))
}

const SIDES = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']
/** Round in a square; in the last one the hero is where they began, if nothing stood in the way. */
async function walk(page, ms) {
  const end = Date.now() + ms
  for (let i = 0; Date.now() < end; i++) {
    const code = SIDES[i % 4]
    await page.keyDown(code)
    await wait(Math.min(1200, Math.max(0, end - Date.now())))
    await page.keyUp(code)
  }
}

const LONG_TEXT = 'The quick brown fox jumps over the lazy dog, and then it does so again. '.repeat(4)

async function measure(browser, name, game) {
  const served = await serveGame(game, 0, options.page && resolve(options.page))
  const page = await BROWSERS[browser](served.url, { ...PHONE, graphics: true, slowdown: Number(options.slow) })
  const told = {}
  try {
    // A window that nobody looks at loses the focus, and the game pauses then.
    await page.command?.('Emulation.setFocusEmulationEnabled', { enabled: true })
    // It presses keys of its own making, which no browser takes for a person's.
    await stayInWindow(page)
    await until(page, 'the document', 'document.body')
    await profiled(page, `${browser}-${name}-open`, async () => {
      await page.evaluate(WATCH)
      await until(page, 'the title page', 'window.bench.title')
    })
    told.title = await page.evaluate('window.bench.title')
    told.shown = await page.evaluate('window.bench.shown ?? window.bench.title')
    // A page that has just appeared takes nothing that is down already.
    await wait(500)
    await profiled(page, `${browser}-${name}-begin`, async () => {
      await page.evaluate('Boolean(window.bench.start().then((said) => (window.bench.said = said)))')
      await until(page, 'the first step', 'window.bench.said')
    })
    Object.assign(told, await page.evaluate('window.bench.said'))
    if (!told.step) throw new Error('The hero takes no step')
    const work = (what, act, stands) => during(page, `${browser}-${name}-${what}`, act, stands)
    if (name === 'fight') {
      told.fight = await work('fight', async () => {
        for (let i = 0; i < 8; i++) {
          await page.keyDown('KeyX')
          await wait(150)
          await page.keyUp('KeyX')
          await wait(450)
        }
      })
      await page.evaluate(`Boolean((() => {
        const scene = window.pixelrpg.excalibur.currentScene
        for (const entity of scene.world.entityManager.entities) for (const part of entity.getComponents())
          if (part.record?.players) for (let i = 0; i < 40; i++) part.record.players.local.bag['thing-' + i] = i + 1
      })())`)
      await page.keyDown('KeyP')
      await wait(300)
      await page.keyUp('KeyP')
      await until(page, 'the pause', 'window.pixelrpg.getRuntimeSnapshot().menu')
      const row = async (code) => {
        await page.keyDown(code)
        await wait(200)
        await page.keyUp(code)
        await wait(200)
      }
      const rows = await page.evaluate('window.pixelrpg.getRuntimeSnapshot().menu.rows')
      for (let i = 0; i < rows.indexOf('bag'); i++) await row('ArrowDown')
      await row('Enter')
      const { length } = await page.evaluate('window.pixelrpg.getRuntimeSnapshot().menu.rows')
      if (length < 40) throw new Error(`The bag has ${length} rows`)
      told.menu = await work(
        'menu',
        async () => {
          for (let i = 0; i < 10; i++) await row('ArrowDown')
        },
        true,
      )
    } else {
      told.walk = await work('walk', () => walk(page, Number(options.walk) * 1000))
      const text = JSON.stringify({ text: LONG_TEXT })
      told.text = await work('text', async () => {
        await page.evaluate(`Boolean(window.pixelrpg.mapEvents.emit('show-text-requested', ${text}) || true)`)
        await wait(3000)
      })
    }
    told.heapMB = await page.evaluate('(performance.memory?.usedJSHeapSize ?? 0) / 1e6')
  } finally {
    await page.close()
    served.close()
  }
  if (page.errors.length) throw new Error(`${name}: ${page.errors.join('\n')}`)
  return told
}

const GAMES = { example: () => join(ROOT, 'games/harvest'), new: newGame, large: largeGame, fight: fightGame }
const unknown = asked.filter((word) => !BROWSERS[word] && !GAMES[word])
if (unknown.length) throw new Error(`Neither a browser nor a game: ${unknown.join(', ')}`)
const some = (all, fallback) => {
  const named = Object.keys(all).filter((word) => asked.includes(word))
  return named.length ? named : fallback
}
if (options.profile) mkdirSync(options.profile, { recursive: true })

const all = {}
const ms = (value) => (value === undefined ? '' : value.toFixed(value < 100 ? 1 : 0)).padStart(8)
console.log(
  `${''.padEnd(24)}${['frames', 'frame', 'slow 5%', 'work', 'slow 5%'].map((word) => word.padStart(8)).join('')}`,
)
try {
  for (const browser of some(BROWSERS, ['chrome']))
    for (const name of some(GAMES, Object.keys(GAMES))) {
      const told = await measure(browser, name, GAMES[name]())
      all[`${browser} ${name}`] = told
      console.log(
        `${browser} ${name}: there after ${ms(told.shown).trim()} ms, title page to be used after ${ms(told.title).trim()} ms, first step ${ms(told.step).trim()} ms after "New game"`,
      )
      for (const what of ['walk', 'text', 'fight', 'menu']) {
        if (!told[what]) continue
        const { frames, frame, slowFrame, work, slowWork } = told[what]
        console.log(
          `  ${what.padEnd(22)}${String(frames).padStart(8)}${[frame, slowFrame, work, slowWork].map(ms).join('')}`,
        )
      }
    }
} finally {
  rmSync(folder, { recursive: true, force: true })
}
if (options.json) writeFileSync(options.json, `${JSON.stringify(all, null, 1)}\n`)
