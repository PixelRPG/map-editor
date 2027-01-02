/** Somebody changes layers and areas while a friend plays on: two whole engines over a made-up line. */

import { describe, expect, it } from '@gjsify/unit'
import { DuplicateLayerCommand, PaintTileCommand } from '../commands/index.ts'
import type { Command, CommandDirection } from '../commands/types.ts'
import { PlacementIdComponent } from '../components/index.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { copyMap } from '../sync/map-copy.ts'
import type { LayerData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { named } from '../utils/named.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, hearDoors, playTwo, throughDoor, type TwoDevices, type TwoPlayed } from './two-devices-rig.ts'
import { type Tile, tileOf } from './two-heroes-rig.ts'

type Device = TwoPlayed['leader']
const GUARD = [
  { type: 'collision' },
  { type: 'stats', maxHp: 5 },
  { type: 'hurtbox' },
  { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0, respawn: false },
]
/** Tiles by their number in the sheet of the rig. */
const [GROUND, WALL, BRIDGE] = [1, 4, 7]

const mapAt = ({ game }: Device, mapId: string): MapResource | undefined => {
  const { loader } = game.engine as unknown as { loader: { resource: { maps: Map<string, MapResource> } } }
  return loader.resource.maps.get(mapId)
}

/** Layers, tiles, things and areas of a map in the copy of that device. */
function contentAt(device: Device, mapId = 'room') {
  const map = mapAt(device, mapId)
  // What was painted on a map that is shown is in its tilemaps until somebody asks.
  map?.syncShadowToMapData()
  if (!map) return null
  const { layers, tiles, objectPlacements, zones } = copyMap(map.mapData)
  return JSON.parse(JSON.stringify({ layers, tiles, objectPlacements, zones }))
}

const bodyAt = ({ game }: Device, id: string) =>
  game.scene().world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === id)
const hearts = (device: Device, id: string) => bodyAt(device, id)?.get(StatsRuntimeComponent)?.hp ?? null

/** On which tile the friend is, at the leader and at themselves, on whichever map. */
const friendTiles = (rig: TwoPlayed) =>
  [rig.leader, rig.guest].map(({ game }) => {
    const hero = livingMaps(game.scene().engine).flatMap((map) => heroOf(map as MapScene, GUEST) ?? [])[0]
    return hero ? tileOf(hero) : null
  })

/** Where the friend's hero is within their tile, at the leader. Whoever is set on a tile has one place in it. */
function placeInTile(rig: TwoPlayed): string {
  const [hero] = livingMaps(rig.leader.game.scene().engine).flatMap((map) => heroOf(map as MapScene, GUEST) ?? [])
  return hero ? `${hero.pos.x % 16} ${hero.pos.y % 16}` : 'nowhere'
}

/** Whether `build` sets the friend, who stands at `from`, on a tile beside it, and the wall does not push them out. */
async function setsBeside(rig: TwoPlayed, [x, y]: Tile, build: () => unknown): Promise<boolean> {
  const stood = placeInTile(rig)
  expect(friendTiles(rig)).toStrictEqual([
    [x, y],
    [x, y],
  ])
  build()
  await rig.pass(600)
  const [here, there] = friendTiles(rig)
  const steps = here ? Math.abs(here[0] - x) + Math.abs(here[1] - y) : 0
  return here?.join() === there?.join() && steps === 1 && placeInTile(rig) === stood
}

/** Whoever leads builds, and the friend stands at `friendAt`. */
async function building(friendAt: Tile = [7, 5], ground: TwoDevices = {}) {
  const rig = await playTwo({ canPaint: true, hasRoofs: true, ...ground })
  const { engine } = rig.leader.game
  hearDoors(rig)
  engine.buildInRun(true)
  const waits: string[] = []
  engine.events.on(EngineEvent.EDIT_WAITS, ({ kind }) => void waits.push(kind))
  const scene = rig.leader.game.scene()
  const hero = rig.hero(rig.leader, GUEST)
  const [tileX, tileY] = friendAt
  if (hero) arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, hero, { tileX, tileY })
  await rig.pass(500)
  const hurt = (id: string, amount: number) => {
    const target = bodyAt(rig.leader, id)
    if (target) scene.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount })
  }
  return { ...rig, engine, waits, hurt }
}

/** A layer with one wall on it. */
const wallsAt = ([x, y]: Tile): LayerData => ({
  id: 'walls',
  name: 'Walls',
  visible: true,
  sprites: [{ x, y, spriteSetId: 'tiles', spriteId: WALL - 1 }],
})

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a layer that is changed in a run', async () => {
    await it('is the same at the friend after every step, and after every undo and redo', async () => {
      const rig = await building([7, 5], { things: [{ id: 'guard', at: [3, 8], components: GUARD }] })
      const { engine } = rig
      const steps: readonly (() => unknown)[] = [
        () => engine.addLayer({ id: 'hills', name: 'Hills', visible: true, sprites: [] }),
        () => engine.paintTileAt('hills', 4, 9, WALL),
        () => engine.placeObjectAt('guard', 'hills', 9, 9),
        () => engine.renameLayer('hills', 'Mountains'),
        () => engine.setLayerVisible('hills', false),
        () => engine.setLayerLocked('roofs', true),
        () => engine.reorderLayer('hills', 0),
        () => engine.setLayerPlane('hills', 'overlay'),
        () => engine.duplicateLayer('hills', { id: 'more', name: 'More' }),
        () => engine.removeLayer('hills'),
      ]
      const seen = new Set([JSON.stringify(contentAt(rig.leader))])
      const look = async (at: string) => {
        await rig.pass(120)
        expect([at, contentAt(rig.guest), rig.along.problem]).toStrictEqual([at, contentAt(rig.leader), null])
        seen.add(JSON.stringify(contentAt(rig.leader)))
      }
      for (const [i, step] of steps.entries()) {
        expect([i, Boolean(step())]).toStrictEqual([i, true])
        await look(`step ${i}`)
      }
      // Each of them changed something.
      expect([seen.size, rig.waits]).toStrictEqual([steps.length + 1, []])
      for (const i of steps.keys()) {
        expect(engine.undo()).toBe(true)
        await look(`undo ${i}`)
      }
      for (const i of steps.keys()) {
        expect(engine.redo()).toBe(true)
        await look(`redo ${i}`)
      }
    })

    await it('goes and comes back whatever its id is, and the friend stays in', async () => {
      const rig = await building([7, 5], { things: [{ id: 'guard', at: [3, 8], components: GUARD }] })
      const { engine } = rig
      const look = async (at: string) => {
        await rig.pass(120)
        expect([at, contentAt(rig.guest), rig.along.problem]).toStrictEqual([at, contentAt(rig.leader), null])
      }
      // None of our making: an old game, or one made elsewhere.
      for (const id of ['Ground 1', 'Layer_A', 'x'.repeat(80)]) {
        for (const { game } of [rig.leader, rig.guest])
          game.scene().mapResource.mapData.layers.push({ ...wallsAt([4, 9]), id, sprites: [] })
        engine.paintTileAt(id, 4, 9, WALL)
        engine.placeObjectAt('guard', id, 9, 9)
        await look(`${id} there`)
        expect(engine.removeLayer(id)).toBe(true)
        await look(`${id} gone`)
        expect(engine.undo()).toBe(true)
        await look(`${id} back`)
        expect(contentAt(rig.guest)?.layers.at(-1).id).toBe(id)
        expect(engine.duplicateLayer(id, { id: `${id} copy`, name: 'Copy' })).toBe(true)
        await look(`${id} copied`)
        engine.undo()
        engine.removeLayer(id)
        await look(`${id} gone again`)
      }
    })

    await it('brings back who was on it with the hearts they had, at both devices', async () => {
      const rig = await building([7, 5], { areSorted: true, things: [{ id: 'guard', at: [3, 8], components: GUARD }] })
      const both = () => [rig.leader, rig.guest].map((one) => hearts(one, 'guard'))
      rig.hurt('guard', 3)
      await rig.pass(300)
      expect(both()).toStrictEqual([2, 2])
      rig.engine.removeLayer('things')
      await rig.pass(300)
      expect(both()).toStrictEqual([null, null])
      rig.engine.undo()
      await rig.pass(300)
      expect([both(), rig.along.problem]).toStrictEqual([[2, 2], null])
    })

    await it('brings somebody back whole in the next run', async () => {
      const rig = await building([7, 5], { areSorted: true, things: [{ id: 'guard', at: [3, 8], components: GUARD }] })
      const { engine, game } = { engine: rig.engine, game: rig.leader.game }
      rig.hurt('guard', 3)
      await rig.pass(300)
      engine.removeLayer('things')
      await rig.pass(300)
      engine.setRuntimeMode(false)
      game.frame(2)
      engine.setRuntimeMode(true)
      game.frame(2)
      engine.undo()
      game.frame(2)
      expect(hearts(rig.leader, 'guard')).toBe(5)
    })

    await it('sets a friend beside the wall it brings, when it comes and when it is back', async () => {
      const rig = await building([7, 5])
      const { engine } = rig
      const walls = new DuplicateLayerCommand({ layer: wallsAt([7, 5]), index: 1, placements: [] })
      expect(await setsBeside(rig, [7, 5], () => engine.executeCommand(walls))).toBe(true)
      engine.removeLayer('walls')
      await rig.pass(200)
      const scene = rig.leader.game.scene()
      const hero = rig.hero(rig.leader, GUEST)
      const world = { scene, mapResource: scene.mapResource, events: scene.mapEvents }
      if (hero) arriveAt(world, hero, { tileX: 7, tileY: 5 })
      await rig.pass(500)
      expect(await setsBeside(rig, [7, 5], () => engine.undo())).toBe(true)
    })

    await it('sets a friend on the bank when the bridge they stand on goes', async () => {
      const rig = await building([4, 4], { walls: [[7, 5]] })
      const { engine } = rig
      engine.addLayer({ id: 'planks', name: 'Planks', visible: true, sprites: [] })
      engine.paintTileAt('planks', 7, 5, BRIDGE)
      const scene = rig.leader.game.scene()
      const hero = rig.hero(rig.leader, GUEST)
      const world = { scene, mapResource: scene.mapResource, events: scene.mapEvents }
      if (hero) arriveAt(world, hero, { tileX: 7, tileY: 5 })
      await rig.pass(500)
      expect(await setsBeside(rig, [7, 5], () => engine.removeLayer('planks'))).toBe(true)
    })
  })

  await describe('building on another map, where the friend is', async () => {
    await it('sets them beside a wall that is painted under them, or comes with a layer', async () => {
      const layer = new DuplicateLayerCommand({ layer: wallsAt([6, 6]), index: 1, placements: [] })
      const tile = new PaintTileCommand({
        layerId: 'ground',
        tileX: 6,
        tileY: 6,
        spriteId: WALL,
        previousSprites: [{ spriteSetId: 'tiles', spriteId: GROUND - 1 }],
      })
      for (const command of [tile, layer]) {
        const rig = await building()
        await throughDoor(rig, 'cave')
        const build = (direction: CommandDirection, edit: Command = command) => {
          const map = mapAt(rig.leader, 'cave')
          if (map && rig.engine.mayEdit(edit)) rig.engine.editOtherMap(map, 'cave', { command: edit, direction })
        }
        expect([command.kind, await setsBeside(rig, [6, 6], () => build('apply'))]).toStrictEqual([command.kind, true])
        expect(contentAt(rig.guest, 'cave')).toStrictEqual(contentAt(rig.leader, 'cave'))
        build('revert')
        await rig.pass(300)
        expect(contentAt(rig.guest, 'cave')).toStrictEqual(contentAt(rig.leader, 'cave'))
        expect([rig.waits, rig.along.problem]).toStrictEqual([[], null])
      }
    })
  })

  await describe('an area that is changed in a run', async () => {
    await it('is the same at the friend, who hears and sees of it at once', async () => {
      const rig = await building()
      const { engine } = rig
      const told = [0, 0]
      for (const [i, { game }] of [rig.leader, rig.guest].entries())
        game.scene().mapEvents.on(EngineEvent.MAP_AIR_CHANGED, () => void told[i]++)
      const look = async (at: string, times: number) => {
        await rig.pass(120)
        const { zones } = contentAt(rig.leader) ?? {}
        expect([at, contentAt(rig.guest)?.zones, told]).toStrictEqual([at, zones, [times, times]])
        return zones
      }
      const id = engine.addZone('Wood') ?? ''
      await look('add', 1)
      engine.editZone(id, { mood: 'night', music: { soundId: 'song' } })
      const [zone] = await look('mood', 2)
      expect([zone.mood, zone.music]).toStrictEqual(['night', { soundId: 'song' }])
      engine.removeZone(id)
      expect(await look('remove', 3)).toBe(undefined)
      for (let i = 0; i < 3; i++) {
        engine.undo()
        await look(`undo ${i}`, 4 + i)
      }
      expect([rig.waits, rig.along.problem]).toStrictEqual([[], null])
    })
  })
}
