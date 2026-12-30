/**
 * Whoever has a seat has a hero: where the others stand, that they come and go
 * with what is theirs, and that they go through doors and saves together.
 * Everybody is seated the real way, by `Engine.setSeats`.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Keys } from 'excalibur'
import {
  EquippedHandComponent,
  GameSaveStateComponent,
  HeroRingComponent,
  PlayerActorComponent,
  PlayerComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { type SaveStore, SaveWrite } from '../services/save-store.ts'
import { EngineEvent } from '../types/index.ts'
import { standInPad } from '../utils/gamepad.fixture.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { type Field, field, ME, type Tile, tileOf } from './two-heroes-rig.ts'

const [SECOND, THIRD, FOURTH] = ['player-2', 'player-3', 'player-4']
/** Of me, who has the keyboard, and these with a gamepad each. */
const seatsOf = (...others: string[]): Seat[] => [
  { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
  ...others.map((playerId, i) => ({ playerId, source: { kind: 'gamepad', place: i + 1 } as const })),
]
const wall = (x: number): Tile[] => Array.from({ length: 12 }, (_, y) => [x, y])
/** Free tiles in a map that is nothing but wall. */
const onlyOpen = (...open: string[]): Tile[] =>
  Array.from({ length: 144 }, (_, i) => [i % 12, Math.floor(i / 12)] as const).filter(
    ([x, y]) => !open.includes(`${x},${y}`),
  )
const door = (id: string, at: Tile, targetMapId = 'cave', [targetTileX, targetTileY]: Tile = [6, 6]) => ({
  id,
  at,
  components: [
    { type: 'trigger', on: 'walk-onto' },
    { type: 'teleport', targetMapId, targetTileX, targetTileY },
  ],
})
/** Something that is down for as long as somebody stands on it: one thing for on, one for off. */
const plate = (at: Tile) =>
  (['walk-onto', 'walk-off'] as const).map((on) => ({
    id: `plate-${on}`,
    at,
    components: [
      { type: 'trigger', on },
      { type: 'actions', actions: [{ id: on, type: 'set-flag', flag: 'plate-down', value: on === 'walk-onto' }] },
    ],
  }))
const keysOf = ([x, y]: [number, number]): Keys[] => [
  ...(x === 0 ? [] : [x > 0 ? Keys.Right : Keys.Left]),
  ...(y === 0 ? [] : [y > 0 ? Keys.Down : Keys.Up]),
]
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function play(others: string[], ground: Partial<Field> = {}) {
  const game = await field({ start: [5, 5], ...ground })
  const { engine } = game
  game.data.items?.push({ id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand' })
  const files: SaveFile[] = []
  const store = {
    async write(_slot: string, file: SaveFile) {
      files.push(structuredClone(file))
      return SaveWrite.Written
    },
  }
  // As `Engine` does it, whose constructor a played project goes without.
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
  engine.setSaveStore(() => store as unknown as SaveStore)
  const held = new Set<Keys>()
  const pads = [null, ...[1, 2, 3].map(() => standInPad([], [0, 0], { id: 'pad' }))]
  watchGamepads(game.scene().engine, () => pads)
  Object.assign(game.scene().engine.input, {
    keyboard: { isHeld: (key: Keys) => held.has(key), wasPressed: () => false, getKeys: () => [...held] },
  })
  engine.setSeats(seatsOf(...others))
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  const find = (playerId: string) =>
    game.heroes().find((one) => one.isActive && one.get(PlayerComponent)?.playerId === playerId) as Actor | undefined
  const heroOf = (playerId: string) => {
    const hero = find(playerId)
    if (!hero) throw new Error(`${playerId} has no hero`)
    return hero
  }
  return {
    ...game,
    files,
    find,
    heroOf,
    sit(...playerIds: string[]) {
      engine.setSeats(seatsOf(...playerIds))
      game.frame()
    },
    /** Where everybody is, me first. */
    places: () => engine.seats.map(({ playerId }) => tileOf(heroOf(playerId))),
    /** `playerId` walks that way for so many frames, by their own device. */
    walk(playerId: string, stick: [number, number], frames: number) {
      const place = engine.seats.findIndex((seat) => seat.playerId === playerId)
      if (place > 0) pads[place] = standInPad([], stick, { id: 'pad' })
      else for (const key of keysOf(stick)) held.add(key)
      game.frame(frames)
      held.clear()
      if (place > 0) pads[place] = standInPad([], [0, 0], { id: 'pad' })
      game.frame()
    },
    hp: (playerId: string) => heroOf(playerId).get(StatsRuntimeComponent)?.hp,
    hurt: (playerId: string, amount: number) =>
      engine.events.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId }, amount }),
    give(playerId: string, itemId: string, gold: number) {
      engine.events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty: 1, playerId })
      engine.events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: gold, playerId })
    },
    player: (playerId: string) => engine.getRuntimeSnapshot()?.players[playerId],
    async save() {
      engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await later()
      const file = files.at(-1)
      if (!file) throw new Error('nothing was saved')
      return structuredClone(file)
    },
    async load(file: SaveFile) {
      const failure = await engine.loadSave(file)
      if (failure) throw new Error(failure)
      game.frame()
    },
    /** `playerId` steps onto that tile, as the system that walks them says. */
    step: (playerId: string, [tileX, tileY]: Tile) =>
      engine.events.emit(EngineEvent.PLAYER_TILE_CHANGED, { playerId, tileX, tileY, previous: null, facing: 'down' }),
    async arrived() {
      await engine.whenSettled()
      await later()
      await later()
      game.frame()
    },
  }
}

export default async () => {
  await describe('where several heroes stand', async () => {
    if (!DOM_AVAILABLE) return

    await it('is beside the first, at their sides before behind them', async () => {
      const game = await play([SECOND, THIRD, FOURTH])
      expect(game.places()).toStrictEqual([
        [5, 5],
        [6, 5],
        [4, 5],
        [5, 4],
      ])
    })

    await it('is what a corner leaves', async () => {
      const game = await play([SECOND, THIRD, FOURTH], { start: [0, 0] })
      expect(game.places()).toStrictEqual([
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ])
    })

    await it('is not behind a wall, however near', async () => {
      const game = await play([SECOND, THIRD, FOURTH], { start: [5, 5], walls: [...wall(6), [4, 5], [5, 4]] })
      expect(game.places()).toStrictEqual([
        [5, 5],
        [5, 6],
        [4, 6],
        [5, 7],
      ])
    })

    await it('is one behind the other in a corridor, and not in the door at its end', async () => {
      const walls = onlyOpen('4,5', '5,5', '6,5', '7,5')
      const game = await play([SECOND, THIRD, FOURTH], { walls, things: [door('out', [4, 5])] })
      expect(game.places()).toStrictEqual([
        [5, 5],
        [6, 5],
        [7, 5],
        [5, 5],
      ])
    })

    await it('is on the tile of the first where there is no other', async () => {
      const game = await play([SECOND, THIRD], { walls: onlyOpen('5,5') })
      expect(game.places()).toStrictEqual([
        [5, 5],
        [5, 5],
        [5, 5],
      ])
    })

    await it('is not where somebody stands, where something lies, nor on what goes off', async () => {
      const things = [
        { id: 'granny', at: [6, 5], components: [{ type: 'movement' }] },
        { id: 'chest', at: [4, 5], components: [{ type: 'collision' }] },
        { id: 'trap', at: [5, 4], components: [{ type: 'trigger', on: 'walk-off' }] },
      ] as const
      const game = await play([SECOND], { things })
      expect(game.places()[1]).toStrictEqual([5, 6])
    })

    await it('is ashore, but in the water with a first hero who swims', async () => {
      const ashore = await play([SECOND, THIRD, FOURTH], { waterFrom: 6 })
      expect(ashore.places().slice(1)).toStrictEqual([
        [4, 5],
        [5, 4],
        [5, 6],
      ])
      const wet = await play([SECOND, THIRD], { waterFrom: 4 })
      expect(wet.places().slice(1)).toStrictEqual([
        [6, 5],
        [4, 5],
      ])
    })
  })

  await describe('a plate that works while somebody stands on it', async () => {
    if (!DOM_AVAILABLE) return

    /** Everybody on the plate at 8, 5, and how often it has come up since the run began. */
    const onPlate = async (...others: string[]) => {
      const game = await play(others, { things: plate([8, 5]) })
      let ups = 0
      game.engine.events.on(EngineEvent.TRIGGER_FIRED, ({ by }) => {
        if (by === 'walk-off') ups++
      })
      for (const playerId of [ME, ...others]) {
        const [from] = tileOf(game.heroOf(playerId))
        game.walk(playerId, [1, 0], (8 - from) * 10)
      }
      const now = () => {
        game.frame()
        return [SessionState.get(game.scene(), GameSaveStateComponent)?.world.flags['plate-down'], ups]
      }
      expect(game.places()).toStrictEqual([ME, ...others].map(() => [8, 5]))
      expect(now()).toStrictEqual([true, 0])
      return { ...game, now }
    }
    const put = (game: Awaited<ReturnType<typeof play>>, playerId: string, [tileX, tileY]: Tile) => {
      const scene = game.scene()
      const world = { scene, mapResource: scene.mapResource, events: game.engine.events }
      arriveAt(world, game.heroOf(playerId), { tileX, tileY })
    }

    await it('comes up when the only one steps off', async () => {
      const game = await onPlate()
      game.walk(ME, [0, 1], 12)
      expect(game.now()).toStrictEqual([false, 1])
    })

    await it('stays down until the last one steps off, whoever that is', async () => {
      for (const order of [
        [ME, SECOND],
        [SECOND, ME],
      ]) {
        const game = await onPlate(SECOND)
        game.walk(order[0], [0, 1], 12)
        expect(game.now()).toStrictEqual([true, 0])
        game.walk(order[1], [0, -1], 12)
        expect(game.now()).toStrictEqual([false, 1])
      }
    })

    await it('comes up under who gives up their seat, if nobody else is on it', async () => {
      const game = await onPlate(SECOND, THIRD)
      game.sit(THIRD)
      expect(game.now()).toStrictEqual([true, 0])
      game.walk(ME, [0, 1], 12)
      expect(game.now()).toStrictEqual([true, 0])
      game.sit()
      expect(game.now()).toStrictEqual([false, 1])
    })

    await it('comes up after a scene that was going on as somebody gave up their seat', async () => {
      const pause = { type: 'actions', actions: [{ id: 'wait', type: 'wait', ms: 320 }] }
      const scene = { id: 'scene', at: [2, 2] as const, components: [{ type: 'trigger', on: 'walk-onto' }, pause] }
      const game = await play([SECOND], { things: [...plate([8, 5]), scene] })
      const isDown = () => SessionState.get(game.scene(), GameSaveStateComponent)?.world.flags['plate-down']
      game.walk(SECOND, [1, 0], 20)
      game.step(ME, [2, 2])
      game.sit()
      expect(isDown()).toBe(true)
      game.frame(25)
      expect(isDown()).toBe(false)
    })

    await it('comes up under who is put somewhere else, if nobody else is on it', async () => {
      const game = await onPlate(SECOND)
      put(game, SECOND, [2, 2])
      expect(game.now()).toStrictEqual([true, 0])
      put(game, ME, [3, 3])
      expect(game.now()).toStrictEqual([false, 1])
    })

    await it('comes up when the others take along who stands on it, by a door or in a scene', async () => {
      const jump = [
        { id: 'wait', type: 'wait', ms: 32 },
        { id: 'jump', type: 'teleport', targetMapId: 'cave', targetTileX: 6, targetTileY: 6 },
      ]
      const scene = {
        id: 'scene',
        at: [9, 9] as const,
        components: [
          { type: 'trigger', on: 'walk-onto' },
          { type: 'actions', actions: jump },
        ],
      }
      for (const out of [door('out', [9, 9]), scene]) {
        const game = await play([SECOND, THIRD], { things: [...plate([8, 5]), out] })
        game.walk(ME, [1, 0], 30)
        game.walk(THIRD, [1, 0], 40)
        expect(game.places().map(String)).toStrictEqual(['8,5', '6,5', '8,5'])
        const isDown = () => SessionState.get(game.scene(), GameSaveStateComponent)?.world.flags['plate-down']
        expect(isDown()).toBe(true)
        game.step(SECOND, [9, 9])
        game.frame(4)
        await game.arrived()
        expect([game.engine.currentMapId, isDown()]).toStrictEqual(['cave', false])
      }
    })

    await it('does not come up under who is put where they are', async () => {
      const game = await onPlate()
      put(game, ME, [8, 5])
      expect(game.now()).toStrictEqual([true, 0])
    })
  })

  await describe('several heroes in a run', async () => {
    if (!DOM_AVAILABLE) return

    await it('walk through each other, and are still held by walls', async () => {
      const game = await play([SECOND], { walls: [[8, 5]] })
      expect(game.places()[1]).toStrictEqual([6, 5])
      const before = game.heroOf(SECOND).pos.clone()
      game.walk(ME, [1, 0], 60)
      expect(game.places()).toStrictEqual([
        [7, 5],
        [6, 5],
      ])
      expect(game.heroOf(SECOND).pos.distance(before)).toBe(0)
    })

    await it('come before a run too, and are not seen while one edits', async () => {
      const game = await field({ start: [5, 5] })
      await game.engine.loadMap('room')
      game.frame()
      expect(game.heroes()).toHaveLength(1)
      game.engine.setSeats(seatsOf(SECOND))
      game.frame()
      expect((game.heroes() as Actor[]).map(({ graphics }) => graphics.isVisible)).toStrictEqual([false, false])
      // Nobody has played yet, so there is nothing to remember.
      expect(SessionState.get(game.scene(), GameSaveStateComponent)?.players[SECOND]).toBeUndefined()
      game.engine.setSeats([])
      game.frame()
      expect(game.heroes()).toHaveLength(1)
    })

    await it('come in the middle of it, go, and come again with all that is theirs', async () => {
      const game = await play([])
      game.walk(ME, [0, 1], 20)
      const [mine] = game.places()
      game.sit(SECOND)
      expect(game.places()[1]).toStrictEqual([mine[0] + 1, mine[1]])
      expect(game.player(SECOND)?.mapId).toBe('room')
      expect(game.hp(SECOND)).toBe(5)

      game.give(SECOND, 'sword', 7)
      game.hurt(SECOND, 3)
      game.frame()
      const left = structuredClone(game.player(SECOND))
      game.sit()
      expect([game.find(SECOND), game.heroes().length]).toStrictEqual([undefined, 1])
      expect(game.player(SECOND)).toStrictEqual(left)
      expect([left?.bag.sword, left?.gold, game.player(ME)?.gold]).toStrictEqual([1, 7, 0])

      game.walk(ME, [0, 1], 20)
      game.sit(SECOND)
      expect([game.hp(SECOND), game.hp(ME)]).toStrictEqual([2, 5])
      expect(game.player(SECOND)?.bag).toStrictEqual({ sword: 1 })
      game.frame()
      const held = [SECOND, ME].map((playerId) => game.heroOf(playerId).get(EquippedHandComponent)?.itemId)
      expect(held).toStrictEqual(['sword', undefined])
      const [now, beside] = game.places()
      expect(beside).toStrictEqual([now[0] + 1, now[1]])
    })

    await it('keep who they are when one before them leaves', async () => {
      const game = await play([SECOND, THIRD])
      const third = game.heroOf(THIRD)
      game.sit(THIRD)
      expect([game.find(SECOND), game.find(THIRD) === third]).toStrictEqual([undefined, true])
    })

    await it('have each a ring with their number, and a hero alone has none', async () => {
      const game = await play([])
      const rings = () =>
        game.heroes().map(({ children }) => children.map((child) => child.get(HeroRingComponent)?.number))
      expect(rings()).toStrictEqual([[]])
      game.sit(SECOND, THIRD)
      game.frame()
      expect(rings()).toStrictEqual([[1], [2], [3]])
      game.sit(THIRD)
      game.frame()
      expect(rings()).toStrictEqual([[1], [3]])
      game.sit()
      game.frame()
      expect(rings()).toStrictEqual([[]])
      expect(game.entities().filter((one) => one.has(HeroRingComponent))).toHaveLength(0)
      game.sit(SECOND)
      game.frame()
      game.engine.setRuntimeMode(false)
      game.frame()
      expect(rings()).toStrictEqual([[], []])
    })

    await it('are the figures the game names, one it knows no more passed over', async () => {
      const figure = (tilesPerSec: number) => [
        { type: 'visual', spriteSetId: 'none', spriteId: 0 },
        { type: 'movement', tilesPerSec },
        { type: 'stats', maxHp: tilesPerSec },
      ]
      const game = await field({ start: [5, 5], figures: { bo: figure(3), cem: figure(4) } })
      game.data.moreHeroes = ['gone', 'bo', 'cem']
      game.engine.projectChanged()
      game.engine.setSeats(seatsOf(SECOND, THIRD, FOURTH))
      await game.engine.loadMap('room')
      game.engine.setRuntimeMode(true)
      game.frame(2)
      const told = game
        .heroes()
        .map((hero) => [hero.get(PlayerActorComponent)?.speedPxPerSec, hero.get(StatsRuntimeComponent)?.hp])
      expect(told).toStrictEqual([
        [96, 5],
        [48, 3],
        [64, 4],
        [96, 5],
      ])
    })

    await it('get up at once when their hearts are gone, also where that ends the game for the first', async () => {
      const game = await play([SECOND], { getsUp: false })
      let over = 0
      game.engine.events.on(EngineEvent.GAME_OVER, () => void over++)
      game.hurt(SECOND, 9)
      expect([over, game.hp(SECOND), game.hp(ME)]).toStrictEqual([0, 5, 5])
    })
  })

  await describe('several heroes at a door', async () => {
    if (!DOM_AVAILABLE) return

    await it('all go along with whoever goes through it, each with what is theirs', async () => {
      for (const by of [ME, SECOND]) {
        const game = await play([SECOND], { things: [door('out', [9, 9])] })
        const asked: unknown[] = []
        game.engine.events.on(EngineEvent.TELEPORT_REQUESTED, ({ playerId }) => void asked.push(playerId))
        game.give(SECOND, 'apple', 7)
        game.hurt(SECOND, 2)
        game.step(by, [9, 9])
        await game.arrived()
        expect(asked).toStrictEqual([by])
        expect(game.engine.currentMapId).toBe('cave')
        expect(game.places()).toStrictEqual([
          [6, 6],
          [7, 6],
        ])
        expect([game.hp(ME), game.hp(SECOND)]).toStrictEqual([5, 3])
        expect(game.player(SECOND)?.bag).toStrictEqual({ apple: 1 })
      }
    })

    await it('go through the first of two', async () => {
      const things = [door('one', [9, 9], 'cave', [2, 2]), door('two', [9, 8], 'cave', [8, 8])]
      const game = await play([SECOND], { things })
      let loads = 0
      game.engine.events.on(EngineEvent.MAP_LOADED, () => void loads++)
      game.step(SECOND, [9, 9])
      game.step(ME, [9, 8])
      await game.arrived()
      expect([loads, game.places()[0]]).toStrictEqual([1, [2, 2]])
      // The next door is one again.
      game.engine.events.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId: 'room', targetTileX: 3, targetTileY: 3 })
      await game.arrived()
      expect([game.engine.currentMapId, game.places()[0]]).toStrictEqual(['room', [3, 3]])
    })

    await it('share a tile behind one that leads into a corner', async () => {
      const game = await play([SECOND, THIRD], {
        things: [door('out', [9, 9])],
        caveWalls: onlyOpen('6,6', '6,7'),
      })
      game.step(ME, [9, 9])
      await game.arrived()
      expect(game.places()).toStrictEqual([
        [6, 6],
        [6, 7],
        [6, 6],
      ])
    })
  })

  await describe('a save of several heroes', async () => {
    if (!DOM_AVAILABLE) return

    await it('has each where they were, with their hearts and bag', async () => {
      const game = await play([SECOND])
      game.walk(ME, [-1, 0], 10)
      game.walk(SECOND, [0, 1], 20)
      const places = game.places()
      game.give(SECOND, 'apple', 7)
      game.hurt(SECOND, 3)
      game.hurt(ME, 1)
      const file = await game.save()
      expect(Object.keys(file.record.players).sort()).toStrictEqual([ME, SECOND])

      const again = await play([SECOND])
      await again.load(file)
      expect(again.places()).toStrictEqual(places)
      expect([again.hp(ME), again.hp(SECOND)]).toStrictEqual([4, 2])
      expect([again.player(SECOND)?.bag, again.player(SECOND)?.gold]).toStrictEqual([{ apple: 1 }, 7])
    })

    await it('has them beside the first where their place is gone, out of the picture or on another map', async () => {
      const game = await play([SECOND])
      const file = await game.save()
      const loaded = async (
        edit: (record: { tileX: number | null; tileY: number | null; mapId: string | null }) => void,
      ) => {
        const other = structuredClone(file)
        edit(other.record.players[SECOND])
        const again = await play([SECOND], { walls: [[3, 5]] })
        await again.load(other)
        return again.places()[1]
      }
      const beside = [6, 5]
      expect(await loaded((at) => Object.assign(at, { tileX: 4, tileY: 6 }))).toStrictEqual([4, 6])
      expect(await loaded((at) => Object.assign(at, { tileX: 3, tileY: 5 }))).toStrictEqual(beside)
      expect(await loaded((at) => Object.assign(at, { tileX: 11, tileY: 5 }))).toStrictEqual(beside)
      expect(await loaded((at) => Object.assign(at, { tileX: 4, tileY: 6, mapId: 'cave' }))).toStrictEqual(beside)
    })

    await it('may have them on one tile, for they stood there', async () => {
      const game = await play([SECOND])
      const file = await game.save()
      const { tileX, tileY } = file.record.players[ME]
      Object.assign(file.record.players[SECOND], { tileX, tileY })
      await game.load(file)
      expect(game.places()).toStrictEqual([
        [5, 5],
        [5, 5],
      ])
    })

    await it('goes on without who has no seat now, and keeps what is theirs', async () => {
      const game = await play([SECOND])
      game.give(SECOND, 'apple', 7)
      game.hurt(SECOND, 3)
      const file = await game.save()
      const alone = await play([])
      await alone.load(file)
      expect(alone.heroes()).toHaveLength(1)
      expect((await alone.save()).record.players[SECOND]).toStrictEqual(file.record.players[SECOND])
      alone.sit(SECOND)
      expect([alone.hp(SECOND), alone.player(SECOND)?.gold]).toStrictEqual([2, 7])
    })

    await it('is made as the page closes, also for what only the second one did', async () => {
      const game = await play([SECOND])
      const leave = async () => {
        game.engine.events.emit(EngineEvent.PLAYER_LEAVES, {})
        await later()
        return game.files.length
      }
      await leave()
      const before = await leave()
      game.walk(SECOND, [0, 1], 20)
      expect(await leave()).toBe(before + 1)
      game.give(SECOND, 'apple', 0)
      expect(await leave()).toBe(before + 2)
      expect(game.files.at(-1)?.record.players[SECOND].bag).toStrictEqual({ apple: 1 })
    })

    await it('knows nobody else where one plays alone', async () => {
      const nobody = await play([])
      nobody.engine.setSeats([])
      const without = await nobody.save()
      const one = await play([])
      const withSeat = await one.save()
      expect(Object.keys(without.record.players)).toStrictEqual([ME])
      expect(JSON.stringify(withSeat.record)).toBe(JSON.stringify(without.record))
    })
  })
}
