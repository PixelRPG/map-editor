import { describe, expect, it } from '@gjsify/unit'
import { Actor, type Graphic, Scene } from 'excalibur'
import { CollisionComponent } from '../components/collision.component.ts'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { zFor } from '../components/tilemap-plane.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { buildPlaneTileMaps } from '../resource/tilemap-builder.ts'
import { DepthSortSystem } from '../systems/depth-sort.system.ts'
import type { LayerPlane } from '../types/data/LayerData.ts'
import type { MapData } from '../types/data/MapData.ts'
import { applyActorDepth } from './actor-depth.ts'
import { rebuildAllTileGraphics } from './tile-graphics.manager.ts'
import { depthMap } from './tile-cover.ts'

const TILE = 16

/** A map of 10 × 10 tiles with nothing on it. */
function rig() {
  const mapData = {
    name: 'm',
    columns: 10,
    rows: 10,
    tileWidth: TILE,
    tileHeight: TILE,
    layers: [],
  } as unknown as MapData
  const planes = buildPlaneTileMaps(mapData)
  const mapResource = {
    mapData,
    getTileMapForPlane: (plane: LayerPlane) => planes.get(plane),
  } as unknown as MapResource
  const scene = new Scene()
  const system = new DepthSortSystem(mapResource)
  system.onInitialize(scene.world, scene)
  const tileMap = planes.get('hero')
  if (!tileMap) throw new Error('a map has all its planes')

  /** A tile at hero height, painted as the editor does it. */
  const paint = (x: number, y: number, width = TILE, height = TILE) => {
    const tile = tileMap.getTile(x, y)
    if (!tile) throw new Error('no such tile')
    tileMap.addComponent(new MapEditorComponent())
    rebuildAllTileGraphics(tileMap, mapResource, tile)
    tile.addGraphic({ width, height } as Graphic)
  }
  /** Somebody or something `height` pixels high whose feet are at the lower edge of a tile. */
  const put = (tileX: number, tileY: number, plane: LayerPlane, { height = TILE, ...is }: Kind = {}) => {
    const actor = new Actor({ width: TILE, height, x: (tileX + 0.5) * TILE, y: (tileY + 1) * TILE - height / 2 })
    if (is.walks) actor.addComponent(new MovementComponent(4))
    if (is.blocks) actor.addComponent(new CollisionComponent())
    applyActorDepth(actor, plane, depthMap(mapResource))
    scene.add(actor)
    return actor
  }
  return { paint, put, tick: () => system.onUpdate(16) }
}

interface Kind {
  height?: number
  walks?: boolean
  blocks?: boolean
}

const SOMEBODY: Kind = { walks: true }
const HERO: Kind = { walks: true, height: 2 * TILE }

export default async () => {
  await describe('somebody on a layer below the hero', async () => {
    await it('stands before a hero further north and behind one further south', async () => {
      const { put, tick } = rig()
      const child = put(4, 4, 'ground', SOMEBODY)
      const hero = put(4, 3, 'hero', HERO)
      expect(child.z).toBeGreaterThan(hero.z)
      hero.pos.y += 2 * TILE
      tick()
      expect(child.z).toBeLessThan(hero.z)
    })

    await it('sorts with others from there and with those at hero height', async () => {
      const { put } = rig()
      const north = put(4, 3, 'ground', SOMEBODY)
      const enemy = put(4, 4, 'hero', { walks: true, blocks: true })
      const south = put(4, 5, 'ground', SOMEBODY)
      expect(north.z).toBeLessThan(enemy.z)
      expect(enemy.z).toBeLessThan(south.z)
    })

    await it('is behind whatever the layer above has on the same spot', async () => {
      const { put } = rig()
      const above = put(4, 4, 'hero')
      expect(put(4, 4, 'ground', SOMEBODY).z).toBeLessThan(above.z)
    })

    await it('stays covered by a tile at hero height', async () => {
      const { paint, put } = rig()
      paint(4, 4)
      expect(put(4, 4, 'ground', SOMEBODY).z).toBe(zFor('ground'))
      // Only the head is under it.
      expect(put(4, 5, 'ground', HERO).z).toBe(zFor('ground'))
      expect(put(4, 5, 'ground', SOMEBODY).z).toBeGreaterThan(zFor('hero'))
    })

    await it('stays covered by a tile whose picture is larger than its cell', async () => {
      const { paint, put } = rig()
      paint(4, 4, 2 * TILE, 3 * TILE)
      expect(put(5, 2, 'ground', SOMEBODY).z).toBe(zFor('ground'))
      expect(put(5, 1, 'ground', SOMEBODY).z).toBeGreaterThan(zFor('hero'))
      expect(put(3, 4, 'ground', SOMEBODY).z).toBeGreaterThan(zFor('hero'))
    })

    await it('goes under a tile and comes out again, also sideways', async () => {
      const { paint, put, tick } = rig()
      paint(4, 4)
      const child = put(2, 4, 'ground', SOMEBODY)
      child.pos.x += TILE
      tick()
      expect(child.z).toBeGreaterThan(zFor('hero'))
      child.pos.x += 2
      tick()
      expect(child.z).toBe(zFor('ground'))
      child.pos.x += 2 * TILE
      tick()
      expect(child.z).toBeGreaterThan(zFor('hero'))
    })

    await it('is covered as soon as a tile is painted over them', async () => {
      const { paint, put, tick } = rig()
      const child = put(4, 4, 'ground', SOMEBODY)
      tick()
      expect(child.z).toBeGreaterThan(zFor('hero'))
      paint(4, 4)
      tick()
      expect(child.z).toBe(zFor('ground'))
    })

    await it('is above everything the layer of roofs is not', async () => {
      const { put } = rig()
      expect(put(4, 9, 'ground', SOMEBODY).z).toBeLessThan(zFor('overlay'))
      expect(put(4, 4, 'overlay', SOMEBODY).z).toBe(zFor('overlay'))
    })
  })

  await describe('something on a layer below the hero', async () => {
    await it('hides a hero behind it if it blocks the way and is higher than a tile', async () => {
      const { put } = rig()
      const cupboard = put(4, 4, 'ground', { blocks: true, height: 2 * TILE })
      expect(cupboard.z).toBeGreaterThan(put(4, 3, 'hero', HERO).z)
      expect(cupboard.z).toBeLessThan(put(4, 5, 'hero', HERO).z)
    })

    await it('lies under everybody if one can step on it or it is low', async () => {
      const { put } = rig()
      expect(put(4, 4, 'ground').z).toBe(zFor('ground'))
      expect(put(4, 4, 'ground', { height: 2 * TILE }).z).toBe(zFor('ground'))
      expect(put(4, 4, 'ground', { blocks: true }).z).toBe(zFor('ground'))
    })
  })
}
