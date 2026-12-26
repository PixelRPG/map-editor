/** A plane of a map makes its tiles when somebody asks for them, and nobody can tell. */

import { describe, expect, it } from '@gjsify/unit'
import { GraphicsComponent, type Tile, vec } from 'excalibur'

import { PlaneTileMap } from './plane-tile-map.ts'

const plane = (origin?: { x: number; y: number }) =>
  new PlaneTileMap({ pos: vec(100, 0), tileWidth: 16, tileHeight: 16, columns: 40, rows: 30, origin })

/** How often its walls are built anew. */
function countBuilds(map: PlaneTileMap): () => number {
  let builds = 0
  const inner = map as unknown as { rebuildColliders(): void }
  const { rebuildColliders } = inner
  inner.rebuildColliders = () => {
    builds++
    rebuildColliders.call(map)
  }
  return () => builds
}

export default async () => {
  await describe('a plane of a map', async () => {
    await it('has no tile for a cell nobody asked for, and one for ever after', async () => {
      const map = plane()
      expect(map.madeTiles().length).toBe(0)
      expect(map.tileIfMade(3, 2)).toBe(undefined)
      const tile = map.getTile(3, 2) as Tile
      expect([tile.x, tile.y, tile.isSolid]).toStrictEqual([3, 2, false])
      expect(map.getTile(3, 2) === tile && map.tileIfMade(3, 2) === tile).toBe(true)
      expect(map.madeTiles().length).toBe(1)
    })

    await it('ends where the map does, also one that begins left of zero', async () => {
      const map = plane({ x: -3, y: -2 })
      const at = (x: number, y: number) => map.getTile(x, y)?.pos.x ?? null
      expect([at(-3, -2), at(36, 27), at(-4, 0), at(37, 0), at(0, 28)]).toStrictEqual([52, 676, null, null, null])
      const { left, top, right, bottom } = map.get(GraphicsComponent).localBounds
      expect([left, top, right, bottom]).toStrictEqual([-48, -32, 592, 448])
    })

    await it('still counts all its cells where somebody wants the list', async () => {
      const map = plane()
      expect(map.tiles.length).toBe(1200)
      expect([map.tiles[41].x, map.tiles[41].y]).toStrictEqual([1, 1])
      expect(map.tiles[41] === map.getTile(1, 1)).toBe(true)
    })

    await it('moves the tiles it has along with it, and the later ones too', async () => {
      const map = plane()
      const early = map.getTile(1, 0) as Tile
      map.pos = vec(200, 0)
      expect([early.pos.x, map.getTile(2, 0)?.pos.x]).toStrictEqual([216, 232])
    })

    await it('builds no wall anew in a run because a tile is asked for', async () => {
      const map = plane()
      map.setCollisionActive(true)
      map.regions.active.fill(1)
      map.applyRegions()
      const builds = countBuilds(map)
      const isDirty = () => (map as unknown as { _collidersDirty: boolean })._collidersDirty
      const tile = map.getTile(5, 5) as Tile
      expect(isDirty()).toBe(false)
      map.changeTile(tile, () => {
        tile.isSolid = true
      })
      expect(isDirty()).toBe(true)
      map.applyRegions()
      expect(builds()).toBe(1)
      expect(map.getCompositeCollider().getColliders().length).toBe(1)
    })
  })
}
