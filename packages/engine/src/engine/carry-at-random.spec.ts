/**
 * Two or three who lift, carry, throw and put down whatever comes to their mind, between walls, water, doors,
 * hits, saves and people who walk about. **Nothing may ever be lost**: after every step each
 * thing is in one pair of hands or on a tile one can walk to, and the save record says so.
 *
 * The same seeds each time, so that nobody's change is red by chance; `PIXELRPG_SEEDS=100-106`
 * takes others, and `PIXELRPG_AT_RANDOM=carryThree` only that case (`scripts/random-games.mjs`).
 */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Keys } from 'excalibur'
import {
  PlacementIdComponent,
  PlayerActorComponent,
  TeleportComponent,
  TileTransformComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { EngineEvent } from '../types/index.ts'
import { tilePropertiesAt } from '../services/tile-surface.ts'
import { carryField, stone } from './carry-rig.ts'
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
/** `#` a wall, `o` a thing to carry, `D` a door, `S` a sign, `G` a gate that comes and goes, `P` somebody who walks about, `_` a plate, `~` water. The room at the lower left is walled up: nothing may get in there. */
const PLAN = [
  '..o.#.....~~~',
  '....#.o.S.~~~',
  '.D..o...._~~~',
  '....#...D.~~~',
  '###.#..P..~~~',
  '..#.#.....~~~',
  '..#...o...~~~',
  '..####.##.~~~',
  '..#..o..#o~~~',
  '..#.....G.~~~',
]
const at = (sign: string): Tile[] =>
  PLAN.flatMap((row, y) => [...row].flatMap((cell, x): Tile[] => (cell === sign ? [[x, y]] : [])))
const START: Tile = [6, 4]
const STONES = at('o').map((tile, i) => stone(`stone-${i}`, tile))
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

/** What is wrong now; nothing in a game as it should be. */
function faultsOf(game: Game): string[] {
  const faults: string[] = []
  const players = game.engine.seats.map(({ playerId }) => playerId).filter((playerId) => game.find(playerId))
  const hands = players.map((playerId) => game.carried(playerId)).filter((id) => id !== null)
  const ways = reached(game)
  const taken = new Set<string>()
  for (const [id, home] of HOME) {
    const tile = game.tileOfThing(id)
    const held = hands.filter((one) => one === id).length
    if (!game.thing(id)) faults.push(`${id} is gone`)
    if (held + (tile ? 1 : 0) !== 1) faults.push(`${id} is in ${held} hands and on ${tile}`)
    const kept = game.recorded(id) ?? [...home]
    if (tile && kept.join() !== tile.join()) faults.push(`${id} is on ${tile}, and the record has ${kept}`)
    const name = kept.join()
    if (taken.has(name)) faults.push(`two things on ${name}`)
    taken.add(name)
    const beside = WAYS.some(([dx, dy]) => ways.has(`${kept[0] + dx},${kept[1] + dy}`))
    if (!beside) faults.push(`nobody gets to ${id} on ${name}`)
    if ('#DSG_P~'.includes(PLAN[kept[1]]?.[kept[0]] ?? '#')) faults.push(`${id} belongs nowhere like ${name}`)
    if (tilePropertiesAt(game.scene().mapResource, kept[0], kept[1]).surface === 'water')
      faults.push(`${id} is in the water`)
  }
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
  const count = { lifts: 0, throws: 0, putDowns: 0, doors: 0, loads: 0 }
  game.engine.events.on(EngineEvent.THING_THROWN, () => count.throws++)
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
      const [side, thing] = [one(SIDES), game.tileOfThing(one(STONES).id)]
      const [x, y] = [(thing?.[0] ?? 0) - TOWARD[side][0], (thing?.[1] ?? 0) - TOWARD[side][1]]
      const isFree = game.tileOfThing('walker')?.join() !== `${x},${y}`
      if (thing && isFree && '.o'.includes(PLAN[y]?.[x] ?? '#')) game.stand(playerId, [x, y], side)
      return deeds.use(playerId)
    },
    strike: (playerId) => {
      const before = game.carried(playerId)
      tap(playerId, 'attack')
      if (before && !game.carried(playerId)) count.putDowns++
    },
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
    'use',
    'use',
    'both',
    'strike',
    'strike',
    'hurt',
    'wait',
  ]
  const seldom = ['save', 'load', 'seats', 'stop']
  const faults: string[] = []
  for (let turn = 0; turn < TURNS && faults.length === 0; turn++) {
    const [who, what] = [one(seated()), below(12) === 0 ? one(seldom) : one(often)]
    log.push(`${turn}: ${who} ${what}`)
    await deeds[what](who)
    game.frame(2)
    await game.arrived()
    if (game.scene().mapResource.mapData.id !== 'room') {
      count.doors++
      const spawnOverride = { tileX: 6, tileY: 3 }
      await game.engine.loadMap('room', { keepRuntimeMode: true, spawnOverride })
      game.frame(2)
    }
    faults.push(...faultsOf(game))
  }
  log.push(JSON.stringify(count))
  return { faults, log, count }
}

declare const process: { env: Record<string, string | undefined> }
const [FROM, TO] = (process.env.PIXELRPG_SEEDS ?? '1-2').split('-').map(Number)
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
      const sum = { lifts: 0, throws: 0, putDowns: 0, doors: 0, loads: 0 }
      for (let seed = FROM; seed <= (TO ?? FROM); seed++) {
        await it(
          `${name} (seed ${seed})`,
          async () => {
            const { faults, log, count } = await play(seed, name)
            if (faults.length > 0 || process.env.TELL) console.log(`${name} ${seed}:\n${log.join('\n')}`)
            expect(faults).toStrictEqual([])
            for (const what of Object.keys(sum) as (keyof typeof sum)[]) sum[what] += count[what]
          },
          { timeout: 120_000 },
        )
      }
      // Or they prove nothing. One seed alone may do without.
      if ((TO ?? FROM) - FROM < 1) continue
      await it(`${name}: all of it came up`, async () => {
        for (const [what, times] of Object.entries(sum)) expect([what, times > 0]).toStrictEqual([what, true])
      })
    }
  })
}
