#!/usr/bin/env node
/**
 * Play `games/harvest` on the built page in Chrome as a child would, by keys
 * and nothing else: `node scripts/play-harvest.mjs` from the title to the
 * closing words, `node scripts/play-harvest.mjs short` the first task, one door,
 * save, reload, continue. The page is only looked at, never told anything.
 *
 * What to do comes from the fixture of the engine's tests, so the story has one
 * way for both. A picture of every map is in `apps/game-browser/dist/played/`.
 * Fails as `play-in-browser.mjs` does. Build the page first.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findWay } from '../packages/engine/src/utils/find-way.fixture.ts'
import { playToTheKing, toTheFeast } from '../packages/engine/src/utils/harvest-game.fixture.ts'
import { openChrome } from './browser/chrome.mjs'
import { FEET, frames, keyboard, look, mapOf, NEAR, until, walk, WAYS } from './browser/player.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const GAME = join(ROOT, 'games/harvest')
const PICTURES = join(ROOT, 'apps/game-browser/dist/played')
/** For one thing to do: a talk, a fight, the way to a door. */
const TASK_MS = 120_000
/** So many frames without a word, and the scene is over. */
const QUIET_FRAMES = 12
/** A blow reaches so far, in tiles. */
const REACH = 1.5

const read = (path) => JSON.parse(readFileSync(join(GAME, path), 'utf8'))
const project = read('game-project.json')
const library = new Map(project.entityLibrary.map((entry) => [entry.id, entry]))
const maps = new Map(project.maps.map(({ id, path }) => [id, read(path)]))

const partsOf = ({ defId, inline, components = [] }) => [
  ...(library.get(defId)?.components ?? []),
  ...(inline?.components ?? []),
  ...components,
]
const doorOf = (thing) => partsOf(thing).find(({ type }) => type === 'teleport')
const isLoose = (parts) => parts.some(({ type }) => type === 'item')
/** Whoever walks around it: something solid, or somebody to talk to. */
const isInTheWay = (thing) => {
  const parts = partsOf(thing)
  const isAsked = parts.some(({ type, on }) => type === 'trigger' && on === 'action-button')
  return !isLoose(parts) && (isAsked || parts.some(({ type }) => type === 'collision'))
}

/** Which tiles are open, and which placed thing is where, as fractions of a tile. */
const GROUND = `(() => {
  const game = window.pixelrpg
  const scene = game.excalibur.currentScene
  const resource = scene.mapResource
  const map = resource?.mapData
  if (!map) return null
  const layers = ['ground', 'hero', 'overlay'].map((plane) => resource.getTileMapForPlane(plane)).filter(Boolean)
  const isOpen = (x, y) => layers.every((layer) => {
    const tile = layer.getTile(x, y)
    return !tile || (!tile.isSolid && tile.getColliders().length === 0)
  })
  const open = Array.from({ length: map.rows }, (_, y) => Array.from({ length: map.columns }, (_, x) => (isOpen(x, y) ? '.' : '#')).join(''))
  const things = {}
  for (const actor of scene.actors) {
    const id = game.placementIdOf(actor.id)
    // Whoever comes along makes room, so they are in nobody's way.
    if (id && !actor.getComponents().some((part) => part.following === true)) things[id] = { x: actor.pos.x / map.tileWidth, y: actor.pos.y / map.tileHeight }
  }
  return { open, things, feet: ${FEET} }
})()`

/** The ids of the answers on the screen. */
const ANSWERS = `window.pixelrpg.excalibur.currentScene.world.entities
  .flatMap((entity) => entity.getComponents())
  .find((part) => Array.isArray(part.ids) && 'highlight' in part)?.ids ?? []`

/** Somebody at the keyboard who knows the story: the `Walker` of the fixture. */
async function child(page, picture) {
  const hands = keyboard(page)
  let answers = []
  let mapId = mapOf(await look(page))
  /** Everybody who was on this map since the hero came. */
  const met = new Set()
  const ground = async () => {
    const now = await page.evaluate(GROUND)
    for (const id in now?.things) met.add(id)
    return now
  }
  /** What one can tell from the outside that something has happened. */
  const traces = ({ flags, players: { local } }) =>
    JSON.stringify([flags, local.bag, local.gold, local.equipped, local.friends])

  /** Read and answer until the game leaves the hero to the player. */
  const settle = async () => {
    const end = Date.now() + TASK_MS
    for (let quiet = 0; quiet < QUIET_FRAMES; ) {
      if (Date.now() > end) throw new Error('The scene never comes to an end')
      const { ask, dialogue, dialogueOpen, skipOffered, paused, menu } = (await look(page)) ?? { paused: true }
      if (menu) return
      if (ask?.rowsOpen) {
        const ids = await page.evaluate(ANSWERS)
        const row = ids.indexOf(answers[0])
        if (row >= 0) {
          answers.shift()
          await hands.answer(row)
        } else if (ask.leavable && answers.length === 0) await hands.leaveShop()
        else throw new Error(`Asked ${ids.join(' / ')}, but wants to say "${answers[0]}"`)
      } else if (ask && dialogue.page === dialogue.pageCount - 1) {
        // The answers are about to come: a press for the text would take the first of them.
        await frames(page, 2)
      } else if (dialogueOpen) await hands.turnPage()
      else if (skipOffered || paused) await frames(page, 3)
      else {
        await frames(page, 3)
        quiet += 3
        continue
      }
      quiet = 0
    }
  }

  /**
   * Walk until the hero is on a tile that `goal` likes, looking anew at every bend: people
   * walk about. `goal` gets the ground as it is at that moment.
   */
  const walkTo = async (goal, what, { isDoor = () => false, stretch = 8 } = {}) => {
    const end = Date.now() + TASK_MS
    while (Date.now() < end) {
      const run = await look(page)
      if (mapOf(run) !== mapId) return
      if (run.dialogueOpen || run.ask || run.skipOffered) {
        await settle()
        continue
      }
      const now = await ground()
      if (goal(now)(run.playerTile.x, run.playerTile.y)) return
      const taken = new Set()
      for (const thing of maps.get(mapId).objectPlacements ?? []) {
        const at = now.things[thing.id]
        if (at && (isInTheWay(thing) || (doorOf(thing) && !isDoor(thing))))
          taken.add(`${Math.floor(at.x)},${Math.floor(at.y)}`)
      }
      const way = findWay(
        [run.playerTile.x, run.playerTile.y],
        goal(now),
        (x, y) => now.open[y]?.[x] === '.' && !taken.has(`${x},${y}`),
      )
      if (!way) {
        // Somebody stands in a narrow place, or a scene is about to go on.
        await frames(page, 10)
        continue
      }
      // As far as it goes straight on, but not so far that nobody looks up.
      const [first] = way
      const axis = first[0] === run.playerTile.x ? 'y' : 'x'
      const [along, across] = axis === 'x' ? [0, 1] : [1, 0]
      const bend = way.findIndex((tile) => tile[across] !== first[across])
      const straight = way.slice(0, bend < 0 ? stretch : Math.min(bend, stretch))
      await walk(page, hands, axis, straight.at(-1)[along], Date.now() + 5000, NEAR, mapId)
    }
    const { feet } = await look(page)
    throw new Error(`On "${mapId}" the hero never comes ${what}, but stands at ${feet?.x}, ${feet?.y}`)
  }

  const isThere = async (id) => id in ((await ground())?.things ?? {})
  /** The place of somebody: the one that is there now, by its own id or by that of the library. */
  const placeOf = async (who) => {
    const all = maps.get(mapId).objectPlacements.filter(({ id, defId }) => id === who || defId === who)
    const end = Date.now() + 10_000
    for (;;) {
      const { things } = await ground()
      const found = all.find(({ id }) => id in things)
      if (found) return found.id
      // They may come with a scene, or after it.
      const run = await look(page)
      if (run.dialogueOpen || run.ask || run.skipOffered) await settle()
      if (Date.now() > end) throw new Error(`Nobody on "${mapId}" is ${who}`)
      await frames(page, 5)
    }
  }
  const tile = ({ x, y }) => [Math.floor(x), Math.floor(y)]
  const wayOf = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
  const face = async (dx, dy) => {
    const name = wayOf(dx, dy)
    if ((await look(page)).facing === name) return
    await hands.steer(WAYS[name])
    await frames(page, 2)
    await hands.stop(WAYS[name])
    await frames(page, 2)
  }

  return {
    settle,
    get mapId() {
      return mapId
    },
    async talk(who, ...words) {
      const id = await placeOf(who)
      answers = words
      const beside =
        ({ things }) =>
        (x, y) => {
          const [tx, ty] = things[id] ? tile(things[id]) : [NaN, NaN]
          return Math.abs(x - tx) + Math.abs(y - ty) === 1
        }
      const end = Date.now() + TASK_MS
      while (Date.now() < end) {
        await walkTo(beside, `up to ${who}`)
        const { things, feet } = await ground()
        // They have gone for a walk.
        if (!things[id]) continue
        await face(things[id].x - feet.x, things[id].y - feet.y)
        const before = traces(await look(page))
        await hands.act()
        await frames(page, 3)
        const run = await look(page)
        if (run.dialogueOpen || run.ask || run.skipOffered || traces(run) !== before) {
          await settle()
          if (answers.length) throw new Error(`${who} never asked for "${answers[0]}"`)
          return
        }
      }
      throw new Error(`${who} does not answer`)
    },
    async take(what) {
      const id = await placeOf(what)
      const on =
        ({ things }) =>
        (x, y) =>
          !things[id] || tile(things[id]).join() === `${x},${y}`
      await walkTo(on, `onto ${what}`)
      await settle()
    },
    async walkOnto(toX, toY) {
      await walkTo(() => (x, y) => x === toX && y === toY, `to ${toX}, ${toY}`)
      await settle()
    },
    async go(map) {
      const leads = (thing) => doorOf(thing)?.targetMapId === map
      const door = maps.get(mapId).objectPlacements.find(leads)
      if (!door) throw new Error(`No door of "${mapId}" leads to "${map}"`)
      await walkTo(() => (x, y) => x === door.tileX && y === door.tileY, `to the door to ${map}`, { isDoor: leads })
      await until(page, `the map "${map}"`, (run) => mapOf(run) === map && !run.paused && run.playerTile)
      mapId = map
      met.clear()
      await settle()
    },
    /** Go for them and strike, until they are gone. */
    async beat(who) {
      const { things: there } = await ground()
      const wasHere = maps
        .get(mapId)
        .objectPlacements.some(({ id, defId }) => (id === who || defId === who) && met.has(id) && !there[id])
      // One splash for two of them.
      if (wasHere) return
      const id = await placeOf(who)
      const end = Date.now() + TASK_MS
      while (await isThere(id)) {
        if (Date.now() > end) throw new Error(`${who} is never beaten`)
        const run = await look(page)
        if (run.dialogueOpen || run.skipOffered) {
          await settle()
          continue
        }
        const { things, feet } = await ground()
        if (!things[id]) break
        const [dx, dy] = [things[id].x - feet.x, things[id].y - feet.y]
        if (Math.hypot(dx, dy) < REACH) {
          // Turned and struck in one go: they walk on meanwhile.
          const way = WAYS[wayOf(dx, dy)]
          await hands.steer(way)
          await page.keyDown('KeyX')
          // On a slow machine a frame more is a tile too far.
          await frames(page, 1)
          await hands.stop(way)
          await frames(page, 1)
          await page.keyUp('KeyX')
          await frames(page, 2)
          continue
        }
        const near =
          ({ things: now }) =>
          (x, y) =>
            !now[id] || Math.hypot(now[id].x - x - 0.5, now[id].y - y - 0.5) < REACH
        await walkTo(near, `near ${who}`, { stretch: 2 })
      }
      await settle()
    },
    has: async (item) => ((await look(page)).players.local.bag[item] ?? 0) > 0,
    flag: async (id) => (await look(page)).flags[id],
    /** A save by hand, the page anew, and "Continue". */
    async saveAndReload() {
      const place = (run) => JSON.stringify([mapOf(run), run.playerTile])
      const before = await look(page)
      await hands.pause()
      await hands.pick('save')
      await until(page, 'the cards of the slots', ({ saves }) => saves !== null)
      await hands.pick('1')
      await until(page, 'the save', ({ saves }) =>
        saves?.slots.some(({ slotId, kind }) => slotId === '1' && kind === 'ok'),
      )
      await page.reload()
      await until(page, 'the title page after a reload', ({ menu }) => menu?.rows.includes('continue-game'))
      await picture('title-again')
      await hands.pick('continue-game')
      const on = await until(page, 'the run going on', ({ menu, paused }) => !menu && !paused)
      if (place(on) !== place(before)) throw new Error(`Saved at ${place(before)}, goes on at ${place(on)}`)
      if (traces(on) !== traces(before))
        throw new Error(`Not the same after the reload: ${traces(before)} and ${traces(on)}`)
    },
  }
}

/** Says each step and what it took, so that one sees where a red run was and where the time goes. */
function telling(hero) {
  const said =
    (name, step) =>
    async (...words) => {
      const began = performance.now()
      const what = `${name} ${words.join(' ')}`
      try {
        return await step(...words)
      } catch (error) {
        throw new Error(`${what}: ${error.message}`)
      } finally {
        console.log(`  ${what} (${((performance.now() - began) / 1000).toFixed(1)} s)`)
      }
    }
  for (const name of ['talk', 'take', 'walkOnto', 'go', 'beat', 'saveAndReload']) hero[name] = said(name, hero[name])
  return hero
}

async function begin(page, picture) {
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await picture('title')
  await keyboard(page).pick('new-game')
  await until(page, 'the run', ({ menu, playerTile }) => !menu && playerTile)
  const hero = telling(await child(page, picture))
  await hero.settle()
  return hero
}

async function playShort(page, picture) {
  const hero = await begin(page, picture)
  await picture('garden')
  await hero.talk('granny', 'yes')
  await hero.take('lost-spoon')
  await hero.go('kitchen')
  await picture('kitchen')
  await hero.saveAndReload()
  await picture('goes-on')
  await hero.go('garden')
}

async function playWhole(page, picture) {
  const hero = await begin(page, picture)
  const seen = new Set()
  const onMap = async () => {
    seen.add(hero.mapId)
    await picture(hero.mapId)
    if (hero.mapId === 'forest') await hero.saveAndReload()
  }
  await playToTheKing(hero, { onMap })
  await hero.talk('small-king', 'cake')
  await toTheFeast(hero)
  await hero.settle()
  await picture('feast')
  await hero.talk('p-feast-granny', 'home')
  await until(page, 'the closing words', ({ menu }) => menu?.page.startsWith('ending'))
  await frames(page, 30)
  await picture('the-end')
  const missed = [...maps.keys()].filter((id) => !seen.has(id))
  if (missed.length) throw new Error(`Never came to: ${missed.join(', ')}`)
}

const isShort = process.argv[2] === 'short'
mkdirSync(PICTURES, { recursive: true })
const served = await serveGame(GAME)
// A machine without a graphics card draws a small page twice as often.
const page = await openChrome(served.url, { width: 640, height: 360 })
const rates = []
const picture = async (step) => {
  rates.push(Math.round(await page.evaluate('window.pixelrpg?.excalibur.clock.fpsSampler.fps ?? 0')))
  writeFileSync(join(PICTURES, `harvest-${step}.png`), await page.shot())
}
const problems = []
try {
  await (isShort ? playShort : playWhole)(page, picture)
} catch (error) {
  problems.push(error.message)
  await picture('failed').catch(() => {})
}
problems.push(
  ...page.errors.map((text) => `In the console: ${text}`),
  ...served.missing.map((path) => `Not found: ${path}`),
)
await page.close()
served.close()
const took = `${(performance.now() / 1000).toFixed(0)} s, ${Math.min(...rates)} to ${Math.max(...rates)} frames a second`
console.log(`${problems.length ? '✖' : '✔'} ${isShort ? 'The beginning' : 'The whole game'} (${took})`)
for (const problem of problems) console.error(`  ${problem}`)
process.exitCode = problems.length ? 1 : 0
