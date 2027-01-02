/**
 * Two or three who lift, carry, throw and put down whatever comes to their mind, between walls, water, doors,
 * hits, saves and people who walk about. **Nothing may ever be lost**: after every step each
 * thing is in one pair of hands or on a tile one can walk to, and the save record says so. A pot that
 * broke leaves what was in it where one can walk to, and that comes out of it only once. Where a thing leaves
 * a hole, there is one exactly as long as nothing stands there.
 *
 * The same seeds each time, so that nobody's change is red by chance; `PIXELRPG_SEEDS=100-106`
 * takes others, and `PIXELRPG_AT_RANDOM=carryThree` only that case (`scripts/random-games.mjs`).
 */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Keys } from 'excalibur'
import {
  GameSaveStateComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  TeleportComponent,
  TileTransformComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { EngineEvent } from '../types/index.ts'
import { howAway } from '../services/away-things.ts'
import { tilePropertiesAt } from '../services/tile-surface.ts'
import { SessionState } from '../utils/session-state.ts'
import { carryField, note, pot, stone } from './carry-rig.ts'
import { leftBehindOn } from './left-behind-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, plate, SECOND, THIRD } from './seated-rig.ts'
import { say } from './talk-rig.ts'
import { ME, type Tile, tileOf } from './two-heroes-rig.ts'

/** By the name `PIXELRPG_AT_RANDOM` and the nightly run have for them; `scripts/random-games.mjs` reads the names here. */
const CASES = {
  carryTwo: [SECOND],
  carryThree: [SECOND, THIRD],
} as const
type Case = keyof typeof CASES
type Game = Awaited<ReturnType<typeof carryField>>

const TURNS = 120
/** `#` a wall, `o` a thing to carry, `r` one that is read, too, and leaves a hole, `b` one that breaks and has something in it, `D` a door, `S` a sign, `G` a gate that comes and goes, `P` somebody who walks about, `W` an enemy who comes after whoever is near, `_` a plate, `~` water. The room at the lower left is walled up: nothing may get in there. */
const PLAN = [
  '..r.#...b.~~~',
  '....#.o.S.~~~',
  '.D..o...._~~~',
  '....#...D.~~~',
  '###.#..P.W~~~',
  '..#.#.b...~~~',
  '..#...r...~~~',
  '..####.##.~~~',
  '..#..o..#o~~~',
  '..#.b...G.~~~',
]
const at = (sign: string): Tile[] =>
  PLAN.flatMap((row, y) => [...row].flatMap((cell, x): Tile[] => (cell === sign ? [[x, y]] : [])))
const START: Tile = [6, 4]
const STONES = [
  ...at('o').map((tile, i) => stone(`stone-${i}`, tile)),
  ...at('b').map((tile, i) => pot(`pot-${i}`, tile)),
  ...at('r').map((tile, i) => note(`note-${i}`, tile)),
]
const POTS = at('b').map((_, i) => `pot-${i}`)
const NOTES = at('r').map((_, i) => `note-${i}`)
/** Where one stands at the water, and looks to the right. */
const SHORE = PLAN.flatMap((row, y): Tile[] => (row[row.indexOf('~') - 1] === '.' ? [[row.indexOf('~') - 1, y]] : []))
const isPot = (id: string) => id.startsWith('pot-')
const HOME = new Map(STONES.map(({ id, at: tile }) => [id, tile]))
const TOWARD = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const
const SIDES = Object.keys(TOWARD) as (keyof typeof TOWARD)[]
const WAYS: readonly (readonly [number, number])[] = Object.values(TOWARD)

/** Minstd: the same numbers for the same seed, on every machine. */
function dice(seed: number) {
  let now = (seed * 48_271) % 2_147_483_647 || 1
  const below = (count: number) => {
    now = (now * 48_271) % 2_147_483_647
    return now % count
  }
  return { below, one: <T>(all: readonly T[]): T => all[below(all.length)] }
}

const begin = (others: readonly string[]) =>
  carryField([...others], {
    start: START,
    size: [PLAN[0].length, PLAN.length],
    walls: at('#'),
    waterFrom: PLAN[0].indexOf('~'),
    things: [
      ...STONES,
      ...at('D').map((tile, i) => door(`door-${i}`, tile)),
      ...at('_').flatMap((tile) => plate(tile)),
      ...at('S').map((tile) => ({
        id: 'sign',
        at: tile,
        components: [
          { type: 'collision' },
          { type: 'trigger', on: 'action-button' },
          { type: 'actions', actions: [say('hello')] },
        ],
      })),
      ...at('G').map((tile) => ({
        id: 'gate',
        at: tile,
        components: [{ type: 'collision' }, { type: 'presence', when: { type: 'flag-is', flag: 'plate-down' } }],
      })),
      ...at('W').map((tile) => ({
        id: 'wolf',
        at: tile,
        components: [
          { type: 'collision' },
          { type: 'movement', tilesPerSec: 2 },
          { type: 'stats', maxHp: 3 },
          { type: 'hurtbox' },
          { type: 'hostile', behaviour: 'chase', aggroTiles: 3, contactDamage: 1, respawn: true },
        ],
      })),
      ...at('P').map((tile) => ({
        id: 'walker',
        at: tile,
        components: [
          { type: 'collision' },
          { type: 'movement', tilesPerSec: 4 },
          { type: 'npc-route', behavior: 'wander' },
        ],
      })),
    ],
  })

/** Every tile one gets to on foot or swimming from where the heroes are; what can be carried away is no wall. Not worked out by the code that is on trial. */
function reached(game: Game): Set<string> {
  const shut = new Set<string>()
  for (const one of game.entities()) {
    const place = one.isActive && one.get(TileTransformComponent)
    // Whoever walks about goes on, and a gate opens again.
    const isShut = one.has(TeleportComponent) || one.get(PlacementIdComponent)?.id === 'sign'
    if (place && isShut) shut.add(`${place.tileX},${place.tileY}`)
  }
  return reachedFrom(
    game.heroes().map((hero) => tileOf(hero as never) as [number, number]),
    shut,
  )
}

function reachedFrom(starts: readonly Tile[], shut: ReadonlySet<string>): Set<string> {
  const edge = [...starts]
  const found = new Set(edge.map((tile) => tile.join()))
  for (let tile = edge.pop(); tile; tile = edge.pop()) {
    for (const [dx, dy] of WAYS) {
      const [x, y] = [tile[0] + dx, tile[1] + dy]
      const name = `${x},${y}`
      if (found.has(name) || shut.has(name) || PLAN[y]?.[x] === undefined || PLAN[y][x] === '#') continue
      found.add(name)
      edge.push([x, y])
    }
  }
  return found
}

/** Where somebody can stand to throw: not in the room nobody gets into, though the wolf may be right behind its wall. */
const AIMS_FROM = new Set(
  [...reachedFrom([START], new Set())].filter((tile) => at('.').some((one) => one.join() === tile)),
)

/** What is in pieces or was taken for good, and how many apples there are: each pot gives its one once. */
function potsOf(game: Game) {
  const store = SessionState.get(game.scene(), GameSaveStateComponent)
  const bags = Object.values(store?.players ?? {}).map(({ bag }) => bag.apple ?? 0)
  return {
    removed: (store?.world.removedThings ?? []).filter(isPot),
    broken: POTS.filter((id) => howAway(game.scene(), id) === 'broke'),
    apples: bags.reduce((sum, count) => sum + count, 0),
  }
}

/** What is wrong now; nothing in a game as it should be. `isNewVisit`: somebody has just come to the map. */
function faultsOf(game: Game, isNewVisit: boolean): string[] {
  const faults: string[] = []
  const players = game.engine.seats.map(({ playerId }) => playerId).filter((playerId) => game.find(playerId))
  const hands = players.map((playerId) => game.carried(playerId)).filter((id) => id !== null)
  const ways = reached(game)
  const taken = new Set<string>()
  const back = new Map<string, string>()
  const { removed, broken, apples } = potsOf(game)
  const sunk = [...HOME.keys()].filter((id) => howAway(game.scene(), id) === 'sank')
  if (apples !== removed.length) faults.push(`${apples} apples out of ${removed.length} pots`)
  if (isNewVisit && broken.length > 0) faults.push(`${broken} is in pieces from the start`)
  if (isNewVisit && sunk.length > 0) faults.push(`${sunk} is under water from the start`)
  for (const [id, home] of HOME) {
    if (sunk.includes(id)) {
      if (NOTES.includes(id)) faults.push(`${id} went under, and somebody may have to read it`)
      if (game.thing(id) || game.thing(`drop:${id}`)) faults.push(`${id} is there though it went under`)
      const again = (game.recorded(id) ?? home).join()
      if (back.has(again)) faults.push(`${id} and ${back.get(again)} come back to ${again}`)
      back.set(again, id)
      continue
    }
    if (removed.includes(id) || broken.includes(id)) {
      const inside = game.tileOfThing(`drop:${id}`)
      if (game.thing(id)) faults.push(`${id} is there though it broke`)
      // On the next visit it is whole again, and needs a tile of its own there.
      const again = (game.recorded(id) ?? home).join()
      if (!removed.includes(id) && back.has(again)) faults.push(`${id} and ${back.get(again)} come back to ${again}`)
      if (!removed.includes(id)) back.set(again, id)
      if (removed.includes(id) && game.recorded(id)) faults.push(`${id} is gone, and the record has it`)
      if ((inside !== null) !== !removed.includes(id)) faults.push(`what was in ${id} is on ${inside}`)
      if (inside && !ways.has(inside.join())) faults.push(`nobody gets to what was in ${id} on ${inside}`)
      if (inside) taken.add(inside.join())
      continue
    }
    const tile = game.tileOfThing(id)
    const held = hands.filter((one) => one === id).length
    if (!game.thing(id)) faults.push(`${id} is gone`)
    if (held + (tile ? 1 : 0) !== 1) faults.push(`${id} is in ${held} hands and on ${tile}`)
    const kept = game.recorded(id) ?? [...home]
    if (tile && kept.join() !== tile.join()) faults.push(`${id} is on ${tile}, and the record has ${kept}`)
    const name = kept.join()
    if (taken.has(name)) faults.push(`two things on ${name}`)
    taken.add(name)
    if (back.has(name)) faults.push(`${id} and ${back.get(name)} come back to ${name}`)
    back.set(name, id)
    const beside = WAYS.some(([dx, dy]) => ways.has(`${kept[0] + dx},${kept[1] + dy}`))
    if (!beside) faults.push(`nobody gets to ${id} on ${name}`)
    if ('#DSG_PW~'.includes(PLAN[kept[1]]?.[kept[0]] ?? '#')) faults.push(`${id} belongs nowhere like ${name}`)
    if (tilePropertiesAt(game.scene().mapResource, kept[0], kept[1]).surface === 'water')
      faults.push(`${id} is in the water`)
  }
  const covered = new Set(STONES.map(({ id }) => game.tileOfThing(id)?.join()))
  const away = NOTES.filter((id) => !covered.has(HOME.get(id)?.join()))
  const holes = leftBehindOn(game.scene())
  if (holes.join() !== away.map((id) => `${id} ${HOME.get(id)}`).join())
    faults.push(`nothing where ${away} was, and holes: ${holes}`)
  for (const playerId of players) {
    const pc = game.heroOf(playerId).get(PlayerActorComponent)
    // Of who has arrived this very moment nobody knows yet.
    if (pc?.isInWall && !pc.arrivedAt) faults.push(`${playerId} is in a wall`)
  }
  return faults
}

async function play(seed: number, name: Case) {
  const { below, one } = dice(seed)
  const others: readonly string[] = CASES[name]
  const game = await begin(others)
  const log: string[] = []
  const count = {
    lifts: 0,
    pulls: 0,
    throws: 0,
    hits: 0,
    breaks: 0,
    sinks: 0,
    drifts: 0,
    finds: 0,
    putDowns: 0,
    doors: 0,
    loads: 0,
  }
  game.engine.events.on(EngineEvent.THING_THROWN, () => count.throws++)
  game.engine.events.on(EngineEvent.THING_HIT, () => count.hits++)
  game.engine.events.on(EngineEvent.THING_BROKE, () => count.breaks++)
  game.engine.events.on(EngineEvent.THING_SPLASHED, ({ placementId }) =>
    NOTES.includes(placementId) ? count.drifts++ : count.sinks++,
  )
  game.engine.events.on(EngineEvent.THING_REMOVED, () => count.finds++)
  let kept: SaveFile | null = null
  const seated = () => game.engine.seats.map(({ playerId }) => playerId)
  const tap = (playerId: string, button: 'action' | 'attack') => {
    const isMine = playerId === ME
    if (isMine) game.holdKeys([button === 'action' ? Keys.Space : Keys.X])
    else game.press(playerId, [button === 'action' ? Buttons.Face1 : Buttons.Face3])
    game.frame(3)
    if (isMine) game.holdKeys([])
    else game.press(playerId, [])
    game.frame(3)
  }
  const isSomebodyOn = (x: number, y: number) =>
    ['walker', 'wolf'].some((id) => game.tileOfThing(id)?.join() === `${x},${y}`)
  const standBefore = (playerId: string, id: string) => {
    const [side, thing] = [one(SIDES), game.tileOfThing(id)]
    const [x, y] = [(thing?.[0] ?? 0) - TOWARD[side][0], (thing?.[1] ?? 0) - TOWARD[side][1]]
    if (thing && !isSomebodyOn(x, y) && '.or'.includes(PLAN[y]?.[x] ?? '#')) game.stand(playerId, [x, y], side)
  }
  const deeds: Record<string, (playerId: string) => unknown> = {
    walk: (playerId) => game.walk(playerId, [...one(WAYS)], 4 + below(40)),
    use: (playerId) => {
      const before = game.carried(playerId)
      tap(playerId, 'action')
      const after = game.carried(playerId)
      if (!before && after) count.lifts++
    },
    // By chance alone one seldom comes to stand before a thing.
    fetch: (playerId) => {
      standBefore(playerId, one(STONES).id)
      return deeds.use(playerId)
    },
    // What is read out they lift with the other button.
    pull: (playerId) => {
      if (game.carried(playerId)) return deeds.strike(playerId)
      standBefore(playerId, one(NOTES))
      tap(playerId, 'attack')
      if (game.carried(playerId)) count.pulls++
    },
    // They throw what they have at the enemy, from two or three tiles away.
    aim: (playerId) => {
      if (!game.carried(playerId)) deeds.fetch(playerId)
      const [side, wolf, away] = [one(SIDES), game.tileOfThing('wolf'), 2 + below(2)]
      const [x, y] = [(wolf?.[0] ?? 0) - TOWARD[side][0] * away, (wolf?.[1] ?? 0) - TOWARD[side][1] * away]
      if (!game.carried(playerId) || !wolf || isSomebodyOn(x, y) || !AIMS_FROM.has(`${x},${y}`)) return
      game.stand(playerId, [x, y], side)
      return deeds.use(playerId)
    },
    // They throw what they have into the water.
    drown: (playerId) => {
      if (!game.carried(playerId)) return below(2) === 0 ? deeds.pull(playerId) : deeds.fetch(playerId)
      const [x, y] = one(SHORE)
      if (isSomebodyOn(x, y)) return
      game.stand(playerId, [x, y], 'right')
      return deeds.use(playerId)
    },
    // They go and take what was in it.
    find: (playerId) => {
      const tile = game.tileOfThing(`drop:${one(POTS)}`)
      if (tile) game.step(playerId, [tile[0], tile[1]])
    },
    strike: (playerId) => {
      const before = game.carried(playerId)
      tap(playerId, 'attack')
      if (before && !game.carried(playerId)) count.putDowns++
    },
    // On their way they often miss them.
    leave: (playerId) => game.step(playerId, one(at('D'))),
    hurt: (playerId) => game.hurt(playerId, 1 + below(2)),
    both: () => {
      // Everybody presses in the same moment.
      game.holdKeys([Keys.Space])
      for (const playerId of seated().slice(1)) game.press(playerId, [Buttons.Face1])
      game.frame(3)
      game.holdKeys([])
      for (const playerId of seated().slice(1)) game.press(playerId, [])
    },
    wait: () => game.frame(below(60)),
    save: async () => {
      // Refused while somebody talks or is down, as for anybody; then the one before counts.
      await game.save().catch(() => null)
      kept = game.files.at(-1) ?? null
    },
    load: async () => {
      if (!kept) return
      await game.load(structuredClone(kept))
      count.loads++
      if (seated().some((playerId) => game.carried(playerId))) throw new Error('hands are full after a load')
    },
    seats: () => game.sit(...(seated().length > 1 ? others.slice(0, below(others.length)) : others)),
    stop: () => {
      game.engine.setRuntimeMode(false)
      game.frame(2)
      game.engine.setRuntimeMode(true)
      game.frame(2)
    },
  }
  const often = [
    'walk',
    'walk',
    'walk',
    'walk',
    'walk',
    'fetch',
    'fetch',
    'pull',
    'use',
    'use',
    'aim',
    'aim',
    'drown',
    'drown',
    'both',
    'strike',
    'strike',
    'find',
    'find',
    'hurt',
    'wait',
  ]
  const seldom = ['leave', 'save', 'load', 'seats', 'stop']
  const faults: string[] = []
  for (let turn = 0; turn < TURNS && faults.length === 0; turn++) {
    const [who, what] = [one(seated()), below(12) === 0 ? one(seldom) : one(often)]
    log.push(`${turn}: ${who} ${what}`)
    await deeds[what](who)
    let isNewVisit = what === 'stop'
    game.frame(2)
    await game.arrived()
    if (game.scene().mapResource.mapData.id !== 'room') {
      count.doors++
      isNewVisit = true
      const spawnOverride = { tileX: 6, tileY: 3 }
      await game.engine.loadMap('room', { keepRuntimeMode: true, spawnOverride })
      game.frame(2)
    }
    faults.push(...faultsOf(game, isNewVisit))
  }
  log.push(JSON.stringify(count))
  return { faults, log, count }
}

declare const process: { env: Record<string, string | undefined> }
const [FROM, TO] = (process.env.PIXELRPG_SEEDS ?? '1-2').split('-').map(Number)
/**
 * What did not come up in the games asked for is looked for in so many more. The rarest, that somebody takes
 * what was in a pot or loads, is missing in up to six games of ten: in all of them by chance never, and
 * where nobody can do it at all, always.
 */
const MORE_GAMES = 30
const isCase = (name: string): name is Case => Object.hasOwn(CASES, name)
/** Another name than one of these is for another spec of the same run. */
const casesOf = (asked: string): Case[] =>
  asked === '' ? (Object.keys(CASES) as Case[]) : isCase(asked) ? [asked] : []

export default async () => {
  await describe('things that are carried about by people who do whatever comes to their mind', async () => {
    await it('begin with every thing where somebody gets to it', async () => {
      const ways = reachedFrom([START], new Set([...at('D'), ...at('S')].map(String)))
      const isBeside = ([x, y]: Tile) => WAYS.some(([dx, dy]) => ways.has(`${x + dx},${y + dy}`))
      expect(STONES.length > 0).toBe(true)
      expect(STONES.filter((one) => !isBeside(one.at)).map(({ id }) => id)).toStrictEqual([])
    })
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }
    const asked = process.env.PIXELRPG_AT_RANDOM ?? ''
    for (const name of casesOf(asked)) {
      const sum = {
        lifts: 0,
        pulls: 0,
        throws: 0,
        hits: 0,
        breaks: 0,
        sinks: 0,
        drifts: 0,
        finds: 0,
        putDowns: 0,
        doors: 0,
        loads: 0,
      }
      const deeds = Object.keys(sum) as (keyof typeof sum)[]
      const playAndCount = async (seed: number) => {
        const { faults, log, count } = await play(seed, name)
        if (faults.length > 0 || process.env.TELL) console.log(`${name} ${seed}:\n${log.join('\n')}`)
        expect(faults).toStrictEqual([])
        for (const what of deeds) sum[what] += count[what]
      }
      for (let seed = FROM; seed <= (TO ?? FROM); seed++) {
        await it(`${name} (seed ${seed})`, () => playAndCount(seed), { timeout: 120_000 })
      }
      // Or they prove nothing. One seed alone may do without.
      if ((TO ?? FROM) - FROM < 1) continue
      await it(
        `${name}: all of it came up`,
        async () => {
          const missing = () => deeds.filter((what) => sum[what] === 0)
          for (let more = 1; more <= MORE_GAMES && missing().length > 0; more++) await playAndCount((TO ?? FROM) + more)
          expect(missing()).toStrictEqual([])
        },
        { timeout: 120_000 },
      )
    }
  })
}
