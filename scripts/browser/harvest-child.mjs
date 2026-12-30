/** A child who plays `games/harvest`: finds the way, talks, takes, fights. The page is only looked at. */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findWay } from '../../packages/engine/src/utils/find-way.fixture.ts'
import { FEET, frames, keyboard, look, mapOf, mineOf, NEAR, until, untilContinue, walk, WAYS } from './player.mjs'

export const GAME = join(dirname(fileURLToPath(import.meta.url)), '../../games/harvest')
/** For one thing to do: a talk, a fight, the way to a door. */
const TASK_MS = 120_000
/** Over a line an answer takes there and back. */
const HEARD_MS = 1000
/** So many frames without a word, and the scene is over. */
const QUIET_FRAMES = 12
/** A blow reaches so far, in tiles. */
const REACH = 1.5

const read = (path) => JSON.parse(readFileSync(join(GAME, path), 'utf8'))
const project = read('game-project.json')
const library = new Map(project.entityLibrary.map((entry) => [entry.id, entry]))
export const maps = new Map(project.maps.map(({ id, path }) => [id, read(path)]))

const partsOf = ({ defId, inline, components = [] }) => [
  ...(library.get(defId)?.components ?? []),
  ...(inline?.components ?? []),
  ...components,
]
const doorOf = (thing) => partsOf(thing).find(({ type }) => type === 'teleport')
/** The names above the boxes of what they say themselves, in every language. */
const speakersOf = (part) => {
  if (Array.isArray(part)) return part.flatMap(speakersOf)
  if (!part || typeof part !== 'object') return []
  const { speaker, ...rest } = part
  const names = typeof speaker === 'object' ? Object.values(speaker ?? {}) : [speaker]
  return [...names.filter(Boolean), ...speakersOf(Object.values(rest))]
}
const walksAbout = (thing) => partsOf(thing).some(({ type }) => type === 'npc-route')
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
  // Heroes of other players: nobody walks through them.
  const isOther = (part) => typeof part.playerId === 'string' && part.playerId !== (window.me ?? 'local')
  const others = scene.actors
    .filter((actor) => actor.name === 'player' && actor.isActive && actor.getComponents().some(isOther))
    .map(({ collider: { bounds: { center } } }) => [center.x / map.tileWidth, center.y / map.tileHeight])
  return { open, things, others, feet: ${FEET} }
})()`

/** The ids of the answers on the screen. */
const ANSWERS = `window.pixelrpg.excalibur.currentScene.world.entities
  .flatMap((entity) => entity.getComponents())
  .find((part) => Array.isArray(part.ids) && 'highlight' in part)?.ids ?? []`

/** Somebody who knows the story, at the keyboard when nothing is said: the `Walker` of the fixture. */
export async function child(page, picture, hands = keyboard(page)) {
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
  const traces = (run) => {
    const { bag, gold, equipped, friends } = mineOf(run)
    return JSON.stringify([run.flags, bag, gold, equipped, friends])
  }

  /** Read and answer until the game leaves the hero to the player; without `waits` also until it is another one's turn. */
  const settle = async ({ waits = true } = {}) => {
    const end = Date.now() + TASK_MS
    for (let quiet = 0; quiet < QUIET_FRAMES; ) {
      if (Date.now() > end) throw new Error('The scene never comes to an end')
      const { ask, dialogue, dialogueOpen, skipOffered, paused, menu, turn, hero } = (await look(page)) ?? {
        paused: true,
      }
      if (menu) return
      if (dialogueOpen && turn && turn !== hero) {
        // Another player goes on with this one.
        if (!waits) return
        await frames(page, 3)
      } else if (ask?.rowsOpen) {
        const ids = await page.evaluate(ANSWERS)
        const row = ids.indexOf(answers[0])
        if (row >= 0) {
          answers.shift()
          await hands.answer(row)
          // Over a line the box stays until the leader has heard it.
          await until(page, 'the end of the question', (run) => !run.ask, 2000).catch(() => {})
        } else if (ask.leavable && answers.length === 0) await hands.leave()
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
    let stuck = 0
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
      for (const [x, y] of now.others) taken.add(`${Math.floor(x)},${Math.floor(y)}`)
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
      const { feet } = await look(page)
      const isStuck = feet && run.feet && Math.hypot(feet.x - run.feet.x, feet.y - run.feet.y) < 0.05
      stuck = isStuck ? stuck + 1 : 0
      if (stuck < 3) continue
      // They hang on the corner of somebody who waits for them: a step in another direction.
      const aside = Object.values(WAYS)[stuck % 4]
      await hands.steer(aside)
      await frames(page, 8)
      await hands.stop(aside)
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
  /** Whether `speaker` is somebody else who walks about here, and stepped in between. */
  const isSomebodyElse = (speaker, id) => {
    const all = maps.get(mapId).objectPlacements
    const says = (thing) => speakersOf(partsOf(thing)).includes(speaker)
    return !says(all.find((thing) => thing.id === id)) && all.some((thing) => walksAbout(thing) && says(thing))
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

  const arrive = async (map) => {
    await until(page, `the map "${map}"`, (run) => mapOf(run) === map && !run.paused && run.playerTile)
    mapId = map
    met.clear()
    await settle()
  }

  return {
    settle,
    get mapId() {
      return mapId
    },
    async talk(who, ...words) {
      const id = await placeOf(who)
      const beside =
        ({ things }) =>
        (x, y) => {
          const [tx, ty] = things[id] ? tile(things[id]) : [NaN, NaN]
          return Math.abs(x - tx) + Math.abs(y - ty) === 1
        }
      const end = Date.now() + TASK_MS
      while (Date.now() < end) {
        answers = [...words]
        await walkTo(beside, `up to ${who}`)
        const { things, feet } = await ground()
        // They have gone for a walk.
        if (!things[id]) continue
        await face(things[id].x - feet.x, things[id].y - feet.y)
        const before = traces(await look(page))
        const isAnswer = (run) => run.dialogueOpen || run.ask || run.skipOffered || traces(run) !== before
        await hands.act()
        await frames(page, 3)
        const answer = await until(page, 'an answer', isAnswer, HEARD_MS).catch(() => null)
        if (answer) {
          const speaker = answer.dialogue?.speaker
          if (isSomebodyElse(speaker, id)) {
            // They heard the other one out, and ask again.
            console.log(`  ${speaker} answered instead of ${who}`)
            answers = []
            await settle()
            continue
          }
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
      await arrive(map)
    },
    /** Be on that map: another player has gone through the door. */
    arrive,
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
    has: async (item) => (mineOf(await look(page)).bag[item] ?? 0) > 0,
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
      await untilContinue(page, hands, 'the title page after a reload')
      await picture('title-again')
      await hands.pick('continue-game')
      const on = await until(page, 'the run going on', ({ menu, paused }) => !menu && !paused)
      if (place(on) !== place(before)) throw new Error(`Saved at ${place(before)}, goes on at ${place(on)}`)
      if (traces(on) !== traces(before))
        throw new Error(`Not the same after the reload: ${traces(before)} and ${traces(on)}`)
    },
  }
}
