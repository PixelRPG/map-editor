/** Somebody builds from another page, or a friend who builds along does, on a map that is not on the screen here. */

import { describe, expect, it } from '@gjsify/unit'
import { AddLayerCommand, PaintTileCommand, PlaceObjectCommand } from '../commands/index.ts'
import { PlacementIdComponent } from '../components/index.ts'
import type { Command } from '../commands/types.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { tileOf } from './two-heroes-rig.ts'

type Rig = Awaited<ReturnType<typeof playTwo>>
type Device = Rig['leader']
const WALL = 3

const mapAt = ({ game }: Device, mapId: string): MapResource | undefined => {
  const { loader } = game.engine as unknown as { loader: { resource: { maps: Map<string, MapResource> } } }
  return loader.resource.maps.get(mapId)
}
const thing = (id: string, tileX: number, tileY: number): ObjectPlacement =>
  ({ id, defId: 'rock', layerId: 'ground', tileX, tileY }) as ObjectPlacement

/** On which tiles the bodies of a thing are in every living world of that device. */
const bodiesAt = ({ game }: Device, placementId: string): number[][] =>
  livingMaps(game.scene().engine).flatMap((scene) =>
    scene.world.entities
      .filter((one) => one.isActive && one.get(PlacementIdComponent)?.id === placementId)
      .map((one) => tileOf(one as Parameters<typeof tileOf>[0])),
  )

/** The leader builds in the room, and the friend went through a door if `friendIn` is another map. */
async function building(friendIn: 'room' | 'cave') {
  const rig = await playTwo({ canPaint: true, figures: { rock: [{ type: 'collision' }] } })
  const { engine } = rig.leader.game
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
  engine.buildInRun(true)
  await rig.pass(300)
  if (friendIn === 'cave') {
    const from = rig.leader.game.scene()
    const door = { targetMapId: 'cave', targetTileX: 6, targetTileY: 6, playerId: GUEST }
    mapEventsOf(from)?.emit(EngineEvent.TELEPORT_REQUESTED, door)
    for (let i = 0; i < 100 && rig.guest.game.engine.currentMapId !== 'cave'; i++) await rig.pass(100)
    await rig.pass(600)
  } else await Promise.all([rig.leader, rig.guest].map(({ game }) => game.engine.gameProjectResource?.loadMap('cave')))
  const waits: string[] = []
  engine.events.on(EngineEvent.EDIT_WAITS, ({ kind }) => void waits.push(kind))
  const build = (command: Command, direction: 'apply' | 'revert' = 'apply') => {
    const map = mapAt(rig.leader, 'cave')
    if (map && engine.mayEdit(command)) engine.editOtherMap(map, 'cave', { command, direction })
  }
  return { ...rig, engine, waits, build }
}

/** The same of a map at both devices: its things, and what was painted on that tile. */
const copies = (rig: Rig, mapId: string, [x, y]: readonly [number, number]) =>
  [rig.leader, rig.guest].map((one) => {
    const map = mapAt(one, mapId)
    map?.syncShadowToMapData()
    const painted = map?.mapData.layers[0].sprites?.find((tile) => tile.x === x && tile.y === y)
    return [map?.mapData.objectPlacements?.map(({ id, tileX }) => `${id}@${tileX}`), painted?.spriteId]
  })

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('building on a map that is not on the screen while a friend plays', async () => {
    await it('puts a thing and a wall before the friend who walks about there, on both devices', async () => {
      const rig = await building('cave')
      const { build } = rig
      build(new PlaceObjectCommand({ placement: thing('stone', 9, 9) }))
      // By its number for the map, which begins at 1.
      build(new PaintTileCommand({ layerId: 'ground', tileX: 8, tileY: 6, spriteId: WALL + 1, previousSprites: [] }))
      await rig.pass(400)
      expect([bodiesAt(rig.leader, 'stone'), bodiesAt(rig.guest, 'stone')]).toStrictEqual([[[9, 9]], [[9, 9]]])
      expect(copies(rig, 'cave', [8, 6])).toStrictEqual([
        [['stone@9'], WALL],
        [['stone@9'], WALL],
      ])
      // The friend walks to the right, and the wall holds them at both devices.
      rig.guest.wish = { moveX: 1, moveY: 0 }
      await rig.pass(1500)
      rig.guest.wish = {}
      await rig.pass(400)
      const tiles = [rig.leader, rig.guest].map(({ game }) => {
        const map = livingMaps(game.scene().engine).find((one) => heroOf(one, GUEST))
        const hero = map && heroOf(map as MapScene, GUEST)
        return hero && tileOf(hero)
      })
      expect([tiles, rig.along.problem]).toStrictEqual([
        [
          [7, 6],
          [7, 6],
        ],
        null,
      ])
    })

    await it('changes the copy of a friend who is not there, and they find it so', async () => {
      const rig = await building('room')
      const placed = new PlaceObjectCommand({ placement: thing('stone', 9, 9) })
      rig.build(placed)
      await rig.pass(400)
      expect(copies(rig, 'cave', [8, 6]).map(([things]) => things)).toStrictEqual([['stone@9'], ['stone@9']])
      rig.build(placed, 'revert')
      await rig.pass(400)
      expect(copies(rig, 'cave', [8, 6]).map(([things]) => things)).toStrictEqual([[], []])
      expect(rig.along.problem).toBe(null)
    })

    await it('does not do there what waits for the end of the run, and says so', async () => {
      const rig = await building('room')
      rig.build(
        new AddLayerCommand({
          layer: { id: 'sky', name: 'Sky', visible: true, plane: 'overlay', sprites: [] },
        } as never),
      )
      expect([rig.waits, mapAt(rig.leader, 'cave')?.mapData.layers.length]).toStrictEqual([['layer.add'], 1])
    })
  })
}
