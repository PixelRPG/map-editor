import { describe, expect, it } from '@gjsify/unit'
import { GraphicsComponent } from 'excalibur'
import { MapFormat } from '../format/MapFormat.ts'
import { DataTileMap } from '../resource/data-tile-map.ts'
import { stampCellsAt } from '../resource/tile-stamp.ts'
import { terrainMaskAt } from '../resource/terrain.ts'
import { buildPlaneTileMaps, collectInitialSprites } from '../resource/tilemap-builder.ts'
import type { MapData } from '../types/data/index.ts'
import { zoneCellsError } from '../types/data/ZoneData.ts'
import { clampCameraAxis, restCameraAxis } from '../utils/play-camera.ts'
import { buildAgentMapData } from './agent-map-data.ts'
import { createRegionGrid, regionIndexOfTile } from './collision-regions.ts'
import { DEPTH_BAND, depthSpan, depthZ } from './depth-sort.ts'
import { computeFloodFillRegion } from './flood-fill.ts'
import { boundsIndex, boundsOf, isInBounds, nearestInBounds, sameBounds } from './map-bounds.ts'
import { chunkIndexOfTile, chunkRangeOfRect, makeChunkGrid, makeIndexRange, tileRangeOfChunk } from './tile-chunks.ts'
import { zoneFillCells } from './zone-stroke.ts'

/** Five by four cells, from (-3,-2) to (1,1): room was added on the left and above. */
const GROWN = { columns: 5, rows: 4, origin: { x: -3, y: -2 } }

function grownMap(sprites: { x: number; y: number }[] = []): MapData {
  return {
    ...GROWN,
    id: 'm',
    name: 'm',
    version: '1',
    tileWidth: 16,
    tileHeight: 16,
    layers: [
      {
        id: 'ground',
        name: 'ground',
        type: 'tile',
        visible: true,
        plane: 'ground',
        sprites: sprites.map((at) => ({ ...at, spriteSetId: 's', spriteId: 1 })),
      },
    ],
  } as unknown as MapData
}

export default async () => {
  await describe('the cells of a map that grew to the left and above', async () => {
    await it('has its corners where they are', async () => {
      expect(isInBounds(GROWN, -3, -2)).toBe(true)
      expect(isInBounds(GROWN, 1, 1)).toBe(true)
      expect(isInBounds(GROWN, -4, 0)).toBe(false)
      expect(isInBounds(GROWN, 2, 0)).toBe(false)
      expect(isInBounds(GROWN, 0, 2)).toBe(false)
      expect(boundsIndex(GROWN, -3, -2)).toBe(0)
      expect(boundsIndex(GROWN, 1, 1)).toBe(19)
      expect(nearestInBounds(GROWN, 9, -9)).toStrictEqual({ x: 1, y: -2 })
    })

    await it('writes no origin where the map begins at (0,0)', async () => {
      expect(boundsOf({ columns: 2, rows: 2, origin: { x: 0, y: 0 } })).toStrictEqual({ columns: 2, rows: 2 })
      expect(sameBounds({ columns: 2, rows: 2 }, { columns: 2, rows: 2, origin: { x: 0, y: 0 } })).toBe(true)
      expect(sameBounds(GROWN, { columns: 5, rows: 4 })).toBe(false)
    })

    await it('is read from a file, and a broken origin is refused', async () => {
      const text = JSON.stringify(grownMap())
      expect(MapFormat.deserialize(text).origin).toStrictEqual({ x: -3, y: -2 })
      expect(() => MapFormat.deserialize(text.replace('"x":-3', '"x":-3.5'))).toThrow()
    })

    await it('gives every tile the cell it stands for, on every plane', async () => {
      const map = grownMap([
        { x: -3, y: -2 },
        { x: 1, y: 1 },
        { x: 2, y: 0 },
      ])
      const planes = buildPlaneTileMaps(map)
      const ground = planes.get('ground')
      expect(ground?.getTile(-3, -2)?.x).toBe(-3)
      expect(ground?.getTile(-3, -2)?.pos.x).toBe(-48)
      expect(ground?.getTile(1, 1)?.y).toBe(1)
      expect(ground?.getTile(2, 0) ?? null).toBeNull()
      expect(ground?.getTile(-4, 0) ?? null).toBeNull()
      const box = ground?.get(GraphicsComponent).localBounds
      expect([box?.left, box?.top, box?.right, box?.bottom]).toStrictEqual([-48, -32, 32, 32])
      const sprites = collectInitialSprites(map, planes, () => ({ solid: false }))
      expect([...(sprites.get('ground')?.keys() ?? [])]).toStrictEqual(['-3,-2', '1,1'])
      const closed = buildPlaneTileMaps(map, DataTileMap).get('ground')
      expect(closed?.getTile(-3, -2)?.x).toBe(-3)
      expect(closed?.getTile(2, 0) ?? null).toBeNull()
    })

    await it('is drawn and walked in blocks that begin at its corner', async () => {
      const wide = { columns: 20, rows: 4, origin: { x: -3, y: -2 } }
      const chunks = makeChunkGrid(wide)
      expect(chunkIndexOfTile(chunks, -3, -2)).toBe(0)
      expect(chunkIndexOfTile(chunks, 13, 0)).toBe(1)
      expect(chunkIndexOfTile(chunks, 17, 0)).toBe(-1)
      expect(tileRangeOfChunk(chunks, 1, 0, makeIndexRange())).toStrictEqual({ x0: 13, y0: -2, x1: 17, y1: 2 })
      const all = chunkRangeOfRect(chunks, 16, 16, -48, -32, 272, 32, makeIndexRange())
      expect(all).toStrictEqual({ x0: 0, y0: 0, x1: 2, y1: 1 })
      const first = chunkRangeOfRect(chunks, 16, 16, -48, -32, 208, 32, makeIndexRange())
      expect(first.x1).toBe(1)
      const regions = createRegionGrid(wide)
      expect(regionIndexOfTile(regions, -3, -2)).toBe(0)
      expect(regionIndexOfTile(regions, 13, 0)).toBe(1)
    })

    await it('is filled, stamped and shored to its own edge', async () => {
      expect(computeFloodFillRegion({ x: 0, y: 0 }, GROWN, () => '').length).toBe(20)
      expect(
        zoneFillCells({ ...GROWN, zones: [{ id: 'z', name: 'z', cells: [[-2, -3, 1]] }] }, { x: 0, y: 0 }).length,
      ).toBe(15)
      const stamp = { columns: 2, rows: 1, spriteIds: [1, 2] }
      expect(stampCellsAt(stamp, { x: -4, y: -2 }, GROWN)).toStrictEqual([{ tileX: -3, tileY: -2, spriteId: 2 }])
      // Beyond the corner everything counts as the same terrain, inside nothing does.
      expect(terrainMaskAt(-3, -2, () => false, GROWN)).not.toBe(0)
      expect(terrainMaskAt(0, 0, () => false, GROWN)).toBe(0)
    })

    await it('keeps zones on it, and refuses the ones beside it', async () => {
      expect(zoneCellsError([[-2, -3, 1]], GROWN)).toBeNull()
      expect(zoneCellsError([[-3, 0, 0]], GROWN)).not.toBeNull()
      expect(zoneCellsError([[0, 0, 2]], GROWN)).not.toBeNull()
    })

    await it('is described to the assistant from its corner', async () => {
      const agent = buildAgentMapData(grownMap([{ x: -3, y: -2 }]), new Map())
      expect(agent.origin).toStrictEqual({ x: -3, y: -2 })
      expect(agent.walkability[0]).toBe('.    ')
    })

    await it('is filmed and sorted between its own edges', async () => {
      // The map is wider than the view: the view ends at x = -48.
      expect(clampCameraAxis(-1000, 480, 100, -48)).toBe(2)
      expect(restCameraAxis(-1000, 480, 100, 1, -48)).toBe(2)
      expect(clampCameraAxis(0, 80, 200, -48)).toBe(-8)
      const map = depthSpan({ ...GROWN, tileHeight: 16 })
      const top = depthZ({ plane: 'hero', footY: -32, map })
      expect(depthZ({ plane: 'hero', footY: 32, map }) - top).toBe(DEPTH_BAND)
      expect(depthZ({ plane: 'hero', footY: -16, map }) > top).toBe(true)
    })
  })
}
