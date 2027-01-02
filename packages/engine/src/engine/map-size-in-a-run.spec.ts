/** Somebody makes a map larger or smaller while a friend plays on it: two whole engines over a made-up line. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { ResizeMapCommand } from '../commands/index.ts'
import {
  ActionRunComponent,
  CarriesComponent,
  CompanionComponent,
  DepthSortComponent,
  FliesComponent,
  GameSaveStateComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { boundsAfter, type MapBounds, NO_CHANGE, type SideChange } from '../services/map-bounds.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { bodyAt, building, contentAt, friendTiles, GUARD, hearts, mapAt } from './building-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, throughDoor } from './two-devices-rig.ts'
import type { Tile } from './two-heroes-rig.ts'

type Rig = Awaited<ReturnType<typeof building>>
const WALKER = [
  { type: 'collision' },
  { type: 'movement', tilesPerSec: 4 },
  { type: 'npc-route', behavior: 'route', waypoints: [{ tileX: 9, tileY: 9 }] },
]
const STONE = [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, { type: 'carriable' }]
const TALKS_TO = [
  { type: 'trigger', on: 'action-button' },
  { type: 'actions', actions: [{ id: 'w', type: 'wait', ms: 4000 }] },
]
const TALKS = [
  { type: 'trigger', on: 'walk-onto' },
  { type: 'actions', actions: [{ id: 'w', type: 'wait', ms: 4000 }] },
]

/** The sides of the room move so many tiles, each outwards. */
function resize({ engine, leader }: Rig, change: Partial<SideChange>): void {
  const { mapResource } = leader.game.scene()
  engine.executeCommand(ResizeMapCommand.of(mapResource, boundsAfter(mapResource.mapData, { ...NO_CHANGE, ...change })))
}

const sizeAt = (device: Rig['leader'], mapId = 'room'): MapBounds | undefined => {
  const { columns, rows, origin } = mapAt(device, mapId)?.mapData ?? { columns: 0, rows: 0 }
  return { columns, rows, origin }
}
const both = <T>(rig: Rig, ask: (device: Rig['leader']) => T) => [ask(rig.leader), ask(rig.guest)]
const tileAt = (device: Rig['leader'], id: string) => {
  const at = bodyAt(device, id)?.get(TileTransformComponent)
  return at ? [at.tileX, at.tileY] : null
}
const isSolid = (device: Rig['leader'], [x, y]: Tile) =>
  mapAt(device, 'room')?.getTileMapForPlane('ground')?.getTile(x, y)?.isSolid
/** The friend goes that way for so long, and stands. */
async function walk(rig: Rig, wish: Rig['guest']['wish'], ms: number): Promise<void> {
  rig.guest.wish = wish
  await rig.pass(ms)
  rig.guest.wish = {}
  await rig.pass(600)
}
/** The friend stands on 7, 8, looks to the right and has a stone over the head, which was at 4, 8. */
async function withStone(): Promise<Rig> {
  const rig = await building([5, 8], { things: [{ id: 'stone', at: [4, 8], components: STONE }], canCarry: true })
  const { mapEvents } = rig.leader.game.scene()
  mapEvents.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId: GUEST, tileX: 5, tileY: 8, facing: 'left' })
  await walk(rig, { moveX: 1, moveY: 0 }, 400)
  return rig
}
const carries = (rig: Rig) => (one: Rig['leader']) => rig.hero(one, GUEST)?.get(CarriesComponent)?.thing
const twice = <T>(value: T) => [value, value]

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a map that gets another size in a run', async () => {
    await it('is the same at the friend, also after an undo and a redo', async () => {
      const rig = await building([5, 6], { things: [{ id: 'guard', at: [10, 8], components: GUARD }] })
      const { engine } = rig
      const sizes = new Set<string>()
      const look = async (at: string) => {
        await rig.pass(150)
        const [ours, theirs] = both(rig, (one) => JSON.stringify([sizeAt(one), contentAt(one)]))
        expect([at, theirs === ours, rig.along.problem]).toStrictEqual([at, true, null])
        sizes.add(ours)
      }
      const steps: readonly Partial<SideChange>[] = [{ right: 4, bottom: 2 }, { left: 3, top: 2 }, { right: -7 }]
      await look('before')
      for (const [i, change] of steps.entries()) {
        resize(rig, change)
        await look(`step ${i}`)
      }
      expect(sizes.size).toBe(4)
      for (const i of steps.keys()) {
        expect(engine.undo()).toBe(true)
        await look(`undo ${i}`)
      }
      for (const i of steps.keys()) {
        expect(engine.redo()).toBe(true)
        await look(`redo ${i}`)
      }
      expect(sizes.size).toBe(4)
    })

    await it('leaves everybody who they are and where they are', async () => {
      const things = [
        { id: 'guard', at: [3, 8] as Tile, components: GUARD },
        { id: 'walker', at: [2, 9] as Tile, components: WALKER },
      ]
      const rig = await building([7, 5], { things })
      rig.hurt('guard', 3)
      await rig.pass(900)
      const bodies = both(rig, (one) => ['guard', 'walker'].map((id) => bodyAt(one, id)))
      const walked = tileAt(rig.leader, 'walker')
      expect([walked?.[0] !== 2, both(rig, (one) => hearts(one, 'guard'))]).toStrictEqual([true, [2, 2]])
      for (const change of [{ right: 4 }, { left: 3, top: 1 }, { bottom: -1 }]) {
        resize(rig, change)
        expect(tileAt(rig.leader, 'walker')).toStrictEqual(walked)
      }
      await rig.pass(100)
      expect(both(rig, (one) => hearts(one, 'guard'))).toStrictEqual([2, 2])
      const now = both(rig, (one) => ['guard', 'walker'].map((id) => bodyAt(one, id)))
      expect(now.flat().map((body, i) => body === bodies.flat()[i])).toStrictEqual([true, true, true, true])
    })

    await it('takes what is cut off, and brings it back with the hearts it had', async () => {
      const rig = await building([5, 6], { things: [{ id: 'guard', at: [10, 8], components: GUARD }] })
      rig.hurt('guard', 3)
      await rig.pass(300)
      resize(rig, { right: -3 })
      await rig.pass(300)
      expect(both(rig, (one) => hearts(one, 'guard'))).toStrictEqual([null, null])
      rig.engine.undo()
      await rig.pass(300)
      expect([both(rig, (one) => hearts(one, 'guard')), rig.along.problem]).toStrictEqual([[2, 2], null])
    })

    await it('sets whoever is outside now on the nearest free tile, the friend and who walked there', async () => {
      const things = [{ id: 'walker', at: [2, 9] as Tile, components: WALKER }]
      const rig = await building([10, 3], { things, walls: [[6, 3]] })
      await rig.pass(2500)
      expect(both(rig, (one) => tileAt(one, 'walker'))).toStrictEqual(twice([9, 9]))
      resize(rig, { right: -5 })
      await rig.pass(600)
      // The wall is on the nearest one, and the next ones are as far.
      const [here, there] = friendTiles(rig)
      expect([here, here?.[0]]).toStrictEqual([there, 6])
      const [walker, theirs] = both(rig, (one) => tileAt(one, 'walker'))
      expect([walker, (walker?.[0] ?? 99) < 7]).toStrictEqual([theirs, true])
      // And they can walk.
      rig.guest.wish = { moveX: -1, moveY: 0 }
      await rig.pass(900)
      rig.guest.wish = {}
      await rig.pass(300)
      expect([friendTiles(rig)[0]?.[0] !== here?.[0], rig.along.problem]).toStrictEqual([true, null])
    })

    await it('brings along who follows the friend', async () => {
      const ann = {
        id: 'ann',
        at: [3, 3] as Tile,
        components: [{ type: 'collision' }, { type: 'movement', tilesPerSec: 4 }],
      }
      const rig = await building([5, 8], { things: [ann] })
      const { mapEvents } = rig.leader.game.scene()
      const entityId = bodyAt(rig.leader, 'ann')?.id ?? 0
      mapEvents.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId, playerId: GUEST })
      await walk(rig, { moveX: 1, moveY: 0 }, 1200)
      const friend = (one: Rig['leader']) => {
        const body = one.game.scene().world.entities.find((any) => any.isActive && any.has(CompanionComponent))
        return body?.get(TileTransformComponent)?.tileX ?? null
      }
      expect(both(rig, (one) => (friend(one) ?? 0) > 6)).toStrictEqual(twice(true))
      resize(rig, { right: -6 })
      await rig.pass(600)
      expect(friendTiles(rig).every((tile) => tile && tile[0] < 6)).toBe(true)
      expect([both(rig, (one) => (friend(one) ?? 99) < 6), rig.along.problem]).toStrictEqual([twice(true), null])
    })

    await it('leaves in the hands of the friend what they carry', async () => {
      const rig = await withStone()
      const held = both(rig, carries(rig))
      expect(held.every((body) => body?.isActive)).toBe(true)
      resize(rig, { right: -5 })
      await rig.pass(600)
      expect(friendTiles(rig)).toStrictEqual(twice([6, 8]))
      const now = both(rig, carries(rig))
      expect([now.map((body, i) => body === held[i]), rig.along.problem]).toStrictEqual([twice(true), null])
    })

    await it('has what is thrown over the new edge come down inside, also for a save', async () => {
      const rig = await withStone()
      const { game } = rig.leader
      game.scene().mapEvents.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
        ...{ playerId: GUEST, tileX: 7, tileY: 8, facing: 'right' },
      })
      await rig.pass(50)
      expect(tileAt(rig.leader, 'stone')).toStrictEqual([10, 8])
      expect(bodyAt(rig.leader, 'stone')?.has(FliesComponent)).toBe(true)
      resize(rig, { right: -3 })
      await rig.pass(900)
      expect(bodyAt(rig.leader, 'stone')?.has(FliesComponent)).toBe(false)
      expect(both(rig, (one) => tileAt(one, 'stone'))).toStrictEqual(twice([8, 8]))
      const { world } = SessionState.get(game.scene(), GameSaveStateComponent) ?? {}
      const left = world?.components.stone?.carriable
      expect(left).toStrictEqual({ tileX: 8, tileY: 8, homeX: 4, homeY: 8 })
      expect(rig.along.problem).toBe(null)
    })

    await it('has somebody who talks outside stand in the way where they are now', async () => {
      const things = [{ id: 'walker', at: [2, 9] as Tile, components: [...WALKER, ...TALKS_TO] }]
      const rig = await building([10, 9], { things })
      await rig.pass(2500)
      const { mapEvents } = rig.leader.game.scene()
      mapEvents.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId: GUEST, tileX: 10, tileY: 9, facing: 'left' })
      await rig.pass(100)
      const body = bodyAt(rig.leader, 'walker')
      expect([tileAt(rig.leader, 'walker'), body?.has(ActionRunComponent)]).toStrictEqual([[9, 9], true])
      resize(rig, { right: -5 })
      await rig.pass(300)
      const [x, y] = tileAt(rig.leader, 'walker') ?? [99, 99]
      expect([x < 7, bodyAt(rig.leader, 'walker') === body]).toStrictEqual([true, true])
      expect(both(rig, (one) => isSolid(one, [x, y]))).toStrictEqual(twice(true))
    })

    await it('keeps what holds a tile, and what lets go of it', async () => {
      const rig = await building([2, 5], { things: [{ id: 'guard', at: [4, 5], components: GUARD }] })
      expect(both(rig, (one) => isSolid(one, [4, 5]))).toStrictEqual([true, true])
      resize(rig, { left: 2, right: 2 })
      await rig.pass(300)
      expect(both(rig, (one) => isSolid(one, [4, 5]))).toStrictEqual([true, true])
      rig.engine.removeObject('guard')
      await rig.pass(300)
      expect(both(rig, (one) => isSolid(one, [4, 5]))).toStrictEqual([false, false])
    })

    await it('has a rock in the water still in the way of who swims', async () => {
      const rock = { id: 'rock', at: [9, 5] as Tile, components: [{ type: 'collision' }] }
      const rig = await building([5, 5], { things: [rock], waterFrom: 8, isDeep: true })
      const look = () => both(rig, (one) => [isSolid(one, [9, 5]), isSolid(one, [9, 6])])
      expect(look()).toStrictEqual(twice([true, false]))
      resize(rig, { left: 2, bottom: 1 })
      await rig.pass(300)
      expect(look()).toStrictEqual(twice([true, false]))
    })

    await it('draws everybody before and behind each other as before', async () => {
      const things = [
        { id: 'guard', at: [4, 4] as Tile, components: GUARD },
        { id: 'other', at: [4, 8] as Tile, components: GUARD },
      ]
      const rig = await building([4, 6], { things, areSorted: true })
      const order = (one: Rig['leader']) => {
        const figures = [bodyAt(one, 'guard'), rig.hero(one, GUEST), bodyAt(one, 'other')] as Actor[]
        expect(figures.every((body) => body?.has(DepthSortComponent))).toBe(true)
        return figures.map(({ z }) => z)
      }
      for (const change of [{ bottom: 20 }, { top: 20 }, { bottom: -20 }]) {
        resize(rig, change)
        // Whoever walks is placed anew, and those who stand have to be as well.
        for (const moveY of [-1, 1]) await walk(rig, { moveX: 0, moveY }, 200)
        for (const z of both(rig, order)) expect([...z].sort((a, b) => a - b)).toStrictEqual(z)
      }
    })

    await it('lets a list go on that somebody set off', async () => {
      const rig = await building([2, 5], { things: [{ id: 'bell', at: [3, 5], components: TALKS }] })
      rig.guest.wish = { moveX: 1, moveY: 0 }
      await rig.pass(500)
      rig.guest.wish = {}
      await rig.pass(200)
      const isOn = () => bodyAt(rig.leader, 'bell')?.has(ActionRunComponent)
      expect(isOn()).toBe(true)
      resize(rig, { left: 2, bottom: 3 })
      await rig.pass(300)
      expect([isOn(), rig.along.problem]).toStrictEqual([true, null])
    })
  })

  await describe('another map that gets another size, where the friend is', async () => {
    await it('has them inside, and is the same at both', async () => {
      const rig = await building([7, 5])
      await throughDoor(rig, 'cave')
      const map = mapAt(rig.leader, 'cave')
      if (!map) throw new Error('no cave')
      const command = ResizeMapCommand.of(map, boundsAfter(map.mapData, { ...NO_CHANGE, right: -8, bottom: -7 }))
      rig.engine.editOtherMap(map, 'cave', { command, direction: 'apply' })
      await rig.pass(600)
      expect(both(rig, (one) => contentAt(one, 'cave'))).toStrictEqual(twice(contentAt(rig.leader, 'cave')))
      const [here, there] = friendTiles(rig)
      expect([here, here?.every((at, i) => at < [4, 5][i])]).toStrictEqual([there, true])
      expect(rig.along.problem).toBe(null)
    })
  })
}
