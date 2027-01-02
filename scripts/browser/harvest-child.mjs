/** A child who plays `games/harvest`: finds the way, talks, takes, fights. The page is only looked at. */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findWay } from '../../packages/engine/src/utils/find-way.fixture.ts'
import {
  clockOf,
  feetOf,
  frames,
  framesOn,
  keyboard,
  look,
  mapOf,
  mineOf,
  NEAR,
  NEARER,
  until,
  untilContinue,
  walk,
  WAYS,
} from './player.mjs'

/** Up from here to the first folder that has the game: in a bundle of the specs "here" is that bundle. */
function gameFolder(from = dirname(fileURLToPath(import.meta.url))) {
  const folder = join(from, 'games/harvest')
  if (existsSync(join(folder, 'game-project.json'))) return folder
  if (dirname(from) === from) throw new Error('No folder above this one has games/harvest')
  return gameFolder(dirname(from))
}
export const GAME = gameFolder()
/** For one thing to do: a talk, a fight, the way to a door. */
const TASK_MS = 120_000
/** Over a line an answer takes there and back. */
const HEARD_MS = 1000
/** So long the map behind a door may take to come. After that the leader never saw them in it. */
const THROUGH_MS = 5000
/** So long whoever is off the map is waited for: their line may be gone for a while. After that they have stopped. */
const AWAY_MS = 15_000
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
/** The same part says that somebody stands and looks up, so not everybody who has it walks. */
const walksAbout = (thing) =>
  partsOf(thing).some(
    ({ type, behavior = 'still', waypoints = [] }) =>
      type === 'npc-route' && (behavior !== 'still' || waypoints.length > 0),
  )
const isLoose = (parts) => parts.some(({ type }) => type === 'item')
/** Whoever walks around it: something solid, or somebody to talk to. */
const isInTheWay = (thing) => {
  const parts = partsOf(thing)
  const isAsked = parts.some(({ type, on }) => type === 'trigger' && on === 'action-button')
  return !isLoose(parts) && (isAsked || parts.some(({ type }) => type === 'collision'))
}

/** Which tiles are open, and which placed thing is where, as fractions of a tile. */
const groundFor = (who) => `(() => {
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
  return { open, things, feet: ${feetOf(who)} }
})()`

export const groundOf = (page) => page.evaluate(groundFor(page.playerId))

const tile = ({ x, y }) => [Math.floor(x), Math.floor(y)]

/** Where somebody or something is that one walks around, on that map as `ground` shows it. */
const takenTiles = (mapId, { things }, isTaken) =>
  new Set(
    (maps.get(mapId).objectPlacements ?? [])
      .filter((thing) => things[thing.id] && isTaken(thing))
      .map((thing) => tile(things[thing.id]).join()),
  )

/** What nobody walks through, and what goes off under a foot: a door, a thing to take. */
export const closedTiles = (mapId, ground) => ({
  walls: takenTiles(mapId, ground, isInTheWay),
  goOff: takenTiles(mapId, ground, (thing) =>
    partsOf(thing).some(({ type, on }) => type === 'teleport' || type === 'item' || on === 'walk-onto'),
  ),
})

const isBeside =
  (at) =>
  ({ tileX, tileY }) =>
    at && Math.max(Math.abs(at.x - tileX), Math.abs(at.y - tileY)) <= 1

/** The ids of the answers on the screen. */
const ANSWERS = `window.pixelrpg.excalibur.currentScene.world.entities
  .flatMap((entity) => entity.getComponents())
  .find((part) => Array.isArray(part.ids) && 'highlight' in part)?.ids ?? []`

/** What a player has. */
const has = ({ bag, gold, equipped, friends }) => [bag, gold, equipped, friends]

/**
 * Somebody who knows the story, at the keyboard when nothing is said: the
 * `Walker` of the fixture. Of several at one page each has a `pageOf` it and
 * `hands` of their own, `handsOf` says whose turn it is in a talk (`null` =
 * that of somebody at another device), and `place` is where all of them are.
 * Where others do as they like, `guess` answers what the story does not ask here.
 * With `goesBack` they go back through the door when somebody else took everybody
 * to another map by mistake.
 */
export async function child(
  page,
  picture,
  hands = keyboard(page),
  {
    handsOf = ({ turn, hero }) => (!turn || turn === hero ? hands : null),
    place = { mapId: null, met: new Set() },
    guess,
    goesBack = false,
  } = {},
) {
  place.mapId ??= mapOf(await look(page))
  const clock = clockOf(page)
  let answers = []
  /** The question that was answered, until it is gone. */
  let answered = null
  const ground = async () => {
    const now = await groundOf(page)
    // Everybody who was on this map since the hero came.
    for (const id in now?.things) place.met.add(id)
    return now
  }
  /** What one can tell from the outside that something has happened. */
  const traces = (run) => JSON.stringify([run.flags, has(mineOf(run))])
  const tracesOfAll = ({ flags, players }) => JSON.stringify([flags, Object.values(players).map(has)])

  /** Read and answer until the game leaves the hero to the player; without `waits` also until it is another one's turn. */
  const settle = async ({ waits = true } = {}) => {
    const end = clock.now() + TASK_MS
    for (let quiet = 0; quiet < QUIET_FRAMES; ) {
      if (clock.now() > end) throw new Error('The scene never comes to an end')
      const run = (await look(page)) ?? { paused: true }
      const { ask, dialogue, dialogueOpen, skipOffered, paused, menu } = run
      const theirs = handsOf(run)
      // Nothing came from the leader for a while: the page goes by itself, and a press now is none for the question.
      if (menu?.page === 'looks-on-moment') {
        await frames(page, 3)
        quiet = 0
        continue
      }
      if (menu) return
      if (answered !== null && !(ask && dialogue?.text === answered)) {
        answered = null
        answers.shift()
      }
      if (dialogueOpen && !theirs) {
        // Another player goes on with this one.
        if (!waits) return
        await frames(page, 3)
      } else if (ask?.rowsOpen) {
        const ids = await page.evaluate(ANSWERS)
        // Somebody heard the answer between the two looks.
        if (ids.length === 0) continue
        const row = ids.indexOf(answers[0])
        if (row >= 0) {
          answered = dialogue?.text ?? ''
          await theirs.answer(row)
          // Over a line the box stays until the leader has heard it. When it stays longer, the press
          // went to nobody, as one does that the page to wait came over: they say the same again.
          await until(page, 'the end of the question', (run) => !run.ask, 2000).catch(() => {})
        } else if (ask.leavable && answers.length === 0) await theirs.leave()
        else if (guess) await theirs.answer(ids.indexOf(guess(ids)))
        else throw new Error(`Asked ${ids.join(' / ')}, but wants to say "${answers[0]}"`)
      } else if (ask && dialogue.page === dialogue.pageCount - 1) {
        // The answers are about to come: a press for the text would take the first of them.
        await frames(page, 2)
      } else if (dialogueOpen) await theirs.turnPage()
      else if (skipOffered || paused) await frames(page, 3)
      else {
        await frames(page, 3)
        quiet += 3
        continue
      }
      quiet = 0
    }
  }

  /** Until their hero is on the map again. */
  const comeBack = () =>
    until(page, 'the hero back on the map', ({ playerTile }) => playerTile, AWAY_MS).catch(() => {
      throw new Error('Whoever wanted to go there has stopped playing')
    })

  /**
   * Walk until the hero is on a tile that `goal` likes, looking anew at every bend: people
   * walk about. `goal` gets the ground as it is at that moment.
   */
  const walkTo = async (goal, what, { isDoor, stretch = 8 } = {}) => {
    const end = clock.now() + TASK_MS
    const isThrough = () =>
      until(page, 'the map behind the door', (run) => mapOf(run) !== place.mapId, THROUGH_MS).catch(() => {})
    let stuck = 0
    while (clock.now() < end) {
      const run = await look(page)
      if (mapOf(run) !== place.mapId) {
        if (isDoor) return
        // Somebody at this screen went through a door with all who sit here. With luck they come back.
        if (guess) throw new Error(`Somebody took everybody from "${place.mapId}" to "${mapOf(run)}"`)
        if (goesBack) await goBack(mapOf(run))
        else await frames(page, 10)
        continue
      }
      if (run.dialogueOpen || run.ask || run.skipOffered) {
        await settle()
        continue
      }
      if (!run.playerTile) {
        await comeBack()
        continue
      }
      const now = await ground()
      if (goal(now)(run.playerTile.x, run.playerTile.y)) {
        if (!isDoor) return
        // By their own screen. The leader may not have them there, and puts them back: then they go again.
        await isThrough()
        continue
      }
      const taken = takenTiles(place.mapId, now, (thing) => isInTheWay(thing) || (doorOf(thing) && !isDoor?.(thing)))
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
      const isDoorAhead = Boolean(isDoor) && bend < 0
      const goes = (which, to, near) =>
        walk(page, hands, which, to, clock.now() + 5000, near, place.mapId, !(isDoorAhead && which === axis))
      await goes(axis, straight.at(-1)[along], NEAR)
      const { feet } = await look(page)
      // On a slow device they are past the door before its map is there. They know that they went through and
      // wait: whoever turns round still walks when the map comes, and is out of its door again.
      // The door may be a little behind the end of this stretch, and they went past both.
      const went = feet
        ? (Math.floor(feet[axis]) - way.at(-1)[along]) * Math.sign(first[along] - run.playerTile[axis])
        : 0
      if (isDoorAhead && went > 0) {
        await isThrough()
        continue
      }
      const isStuck = feet && run.feet && Math.hypot(feet.x - run.feet.x, feet.y - run.feet.y) < 0.05
      stuck = isStuck ? stuck + 1 : 0
      // A foot in the next row hangs on whoever stands there: to the middle of the own one first.
      if (stuck === 1) await (axis === 'x' ? goes('y', run.playerTile.y, NEARER) : goes('x', run.playerTile.x, NEARER))
      if (stuck < 3) continue
      // They hang on the corner of somebody who waits for them: a step in another direction.
      const aside = Object.values(WAYS)[stuck % 4]
      await hands.steer(aside)
      // They may have stood because they are through a door already, and its map is only on its way.
      await framesOn(page, 8, place.mapId)
      await hands.stop(aside)
    }
    const { feet } = await look(page)
    throw new Error(`On "${place.mapId}" the hero never comes ${what}, but stands at ${feet?.x}, ${feet?.y}`)
  }

  const isThere = async (id) => id in ((await ground())?.things ?? {})
  /** The place of somebody: the one that is there now, by its own id or by that of the library. */
  const placeOf = async (who) => {
    const all = maps.get(place.mapId).objectPlacements.filter(({ id, defId }) => id === who || defId === who)
    let end = clock.now() + 10_000
    for (;;) {
      const map = mapOf(await look(page))
      if (goesBack && map !== place.mapId) {
        await goBack(map)
        end = clock.now() + 10_000
      }
      const { things } = await ground()
      const found = all.find(({ id }) => id in things)
      if (found) return found.id
      // They may come with a scene, or after it.
      const run = await look(page)
      if (run.dialogueOpen || run.ask || run.skipOffered) await settle()
      // Nobody comes where a hero stands, or they would be shut in.
      else if (all.some(isBeside(run.playerTile)))
        await walkTo(() => (x, y) => !all.some(isBeside({ x, y })), `out of the way of ${who}`)
      if (clock.now() > end) throw new Error(`Nobody on "${place.mapId}" is ${who}`)
      await frames(page, 5)
    }
  }
  /**
   * Whether the words of `run` are not from the thing `id`: somebody who walks about stepped in between, or the thing
   * itself walked off in the moment of the press, and what is beside the hero answered, like a hole in the ground.
   * Or another player found something just then, and the scene is theirs.
   */
  const isSomebodyElse = ({ dialogueOpen, dialogue, turn, hero }, id) => {
    if (turn && hero && turn !== hero) return true
    const speaker = dialogue?.speaker
    const all = maps.get(place.mapId).objectPlacements
    const says = (thing) => speakersOf(partsOf(thing)).includes(speaker)
    const meant = all.find((thing) => thing.id === id)
    if (says(meant)) return false
    return (dialogueOpen && walksAbout(meant)) || all.some((thing) => walksAbout(thing) && says(thing))
  }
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
    place.mapId = map
    place.met.clear()
    await settle()
  }
  const go = async (map) => {
    const leads = (thing) => doorOf(thing)?.targetMapId === map
    const door = maps.get(place.mapId).objectPlacements.find(leads)
    if (!door) throw new Error(`No door of "${place.mapId}" leads to "${map}"`)
    await walkTo(() => (x, y) => x === door.tileX && y === door.tileY, `to the door to ${map}`, { isDoor: leads })
    await arrive(map)
  }
  const goBack = async (from) => {
    const home = place.mapId
    console.log(`  somebody took everybody from "${home}" to "${from}", and they go back`)
    await arrive(from)
    await go(home)
  }

  return {
    settle,
    get mapId() {
      return place.mapId
    },
    async talk(who, ...words) {
      const id = await placeOf(who)
      const beside =
        ({ things }) =>
        (x, y) => {
          if (!things[id]) return true
          const [tx, ty] = tile(things[id])
          return Math.abs(x - tx) + Math.abs(y - ty) === 1
        }
      const end = clock.now() + TASK_MS
      while (clock.now() < end) {
        answers = [...words]
        await walkTo(beside, `up to ${who}`)
        const { things, feet } = await ground()
        if (!things[id]) {
          // For somebody who came first, or for a moment.
          if (guess) throw new Error(`${who} is gone`)
          await frames(page, 10)
          continue
        }
        if (!feet) continue
        await face(things[id].x - feet.x, things[id].y - feet.y)
        const before = traces(await look(page))
        const isAnswer = (run) => run.dialogueOpen || run.ask || run.skipOffered || traces(run) !== before
        await hands.act()
        await frames(page, 3)
        const answer = await until(page, 'an answer', isAnswer, HEARD_MS).catch(() => null)
        if (answer) {
          if (isSomebodyElse(answer, id)) {
            // They heard the other one out, and ask again.
            console.log(`  ${answer.dialogue?.speaker ?? 'something beside them'} answered instead of ${who}`)
            answers = []
            await settle()
            continue
          }
          await settle()
          if (answers.length && !guess) throw new Error(`${who} never asked for "${answers[0]}"`)
          answers = []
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
    go,
    /** Be on that map: another player has gone through the door. */
    /** Go for them and strike, until they are gone. */
    async beat(who) {
      const { things: there } = await ground()
      const wasHere = maps
        .get(place.mapId)
        .objectPlacements.some(({ id, defId }) => (id === who || defId === who) && place.met.has(id) && !there[id])
      // One splash for two of them.
      if (wasHere) return
      const id = await placeOf(who)
      const end = clock.now() + TASK_MS
      while (await isThere(id)) {
        if (clock.now() > end) throw new Error(`${who} is never beaten`)
        const run = await look(page)
        if (run.dialogueOpen || run.skipOffered) {
          await settle()
          continue
        }
        const { things, feet } = await ground()
        if (!things[id]) break
        if (!feet) {
          await comeBack()
          continue
        }
        const [dx, dy] = [things[id].x - feet.x, things[id].y - feet.y]
        if (Math.hypot(dx, dy) < REACH) {
          // Turned and struck in one go: they walk on meanwhile.
          const way = WAYS[wayOf(dx, dy)]
          await hands.steer(way)
          await hands.strike()
          // On a slow machine a frame more is a tile too far.
          await frames(page, 1)
          await hands.stop(way)
          await frames(page, 1)
          await hands.struck()
          await frames(page, 2)
          continue
        }
        const near =
          ({ things: now }) =>
          (x, y) =>
            !now[id] || Math.hypot(now[id].x - x - 0.5, now[id].y - y - 0.5) < REACH
        await walkTo(near, `near ${who}`, { stretch: 2 })
        // Near enough by the tile, but not by the feet: they come nearer by themselves.
        await frames(page, 1)
      }
      await settle()
    },
    has: async (item) => (mineOf(await look(page)).bag[item] ?? 0) > 0,
    flag: async (id) => (await look(page)).flags[id],
    /** A save by hand, the page anew, and "Continue"; `comeBack` lets the others sit down again, who have their own things then. */
    async saveAndReload(comeBack) {
      const spot = (run) => JSON.stringify([mapOf(run), run.playerTile])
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
      let on = await until(page, 'the run going on', ({ menu, paused }) => !menu && !paused)
      if (spot(on) !== spot(before)) throw new Error(`Saved at ${spot(before)}, goes on at ${spot(on)}`)
      if (comeBack) {
        await comeBack()
        on = await look(page)
      }
      if (tracesOfAll(on) !== tracesOfAll(before))
        throw new Error(`Not the same after the reload: ${tracesOfAll(before)} and ${tracesOfAll(on)}`)
    },
  }
}
