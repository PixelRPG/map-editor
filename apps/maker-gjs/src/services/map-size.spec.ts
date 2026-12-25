import { describe, expect, it } from '@gjsify/unit'
import { boundsAfter, type GameProjectData, type MapData, NO_CHANGE, sideLimits } from '@pixelrpg/engine'
import { cutCheck } from './map-size.ts'

const tile = (x: number, y: number, spriteId = 1) => ({ x, y, spriteSetId: 's', spriteId })
const start = { id: 'start', name: 'Start', components: [{ type: 'spawn-point' }] }
const door = (id: string, targetMapId: string, targetTileX: number, tileX = 0) => ({
  id,
  layerId: 'ground',
  tileX,
  tileY: 0,
  inline: { id: `${id}-d`, name: id, components: [{ type: 'teleport', targetMapId, targetTileX, targetTileY: 1 }] },
})

/** 6 x 2 of grass; a path on (4,0) and a roof on (4,0) and (5,1). */
const village = {
  id: 'village',
  name: 'Village',
  columns: 6,
  rows: 2,
  floor: { layerId: 'ground', spriteSetId: 's', spriteId: 1 },
  layers: [
    {
      id: 'ground',
      sprites: Array.from({ length: 12 }, (_, i) => tile(i % 6, Math.floor(i / 6), i === 4 ? 7 : 1)),
    },
    { id: 'roof', sprites: [tile(4, 0, 9), tile(5, 1, 9)] },
  ],
  objectPlacements: [
    { id: 'hero', layerId: 'ground', tileX: 1, tileY: 0, defId: 'start' },
    door('own', 'village', 5, 5),
  ],
  zones: [{ id: 'z', name: 'Z', cells: [[0, 3, 5]] }],
} as unknown as MapData
const cave = (x: number) => ({ id: 'cave', name: 'Cave', layers: [], objectPlacements: [door('out', 'village', x)] })

const check = (arrivesAt: number) =>
  cutCheck(village, { entityLibrary: [start] } as unknown as GameProjectData, [
    village,
    cave(arrivesAt) as unknown as MapData,
  ])

export default async () => {
  await describe('another size for a map', async () => {
    await it('moves only the edge of the side it is for', async () => {
      expect(boundsAfter(village, { ...NO_CHANGE, top: 3, left: -1 })).toStrictEqual({
        columns: 5,
        rows: 5,
        origin: { x: 1, y: -3 },
      })
    })

    await it('keeps every map between 1 and 512 tiles, whatever the other side does', async () => {
      expect(sideLimits(20, 0)).toStrictEqual({ lower: -19, upper: 492 })
      expect(sideLimits(20, 10)).toStrictEqual({ lower: -29, upper: 482 })
    })

    await it('counts what goes, a cell once and plain ground not at all', async () => {
      const cut = check(0)(boundsAfter(village, { ...NO_CHANGE, right: -2 }))
      expect(cut).toStrictEqual({ loss: { things: 1, tiles: 2, zones: 1 }, block: null })
      const more = check(0)(boundsAfter(village, { ...NO_CHANGE, right: 4, top: 1 }))
      expect(more).toStrictEqual({ loss: { things: 0, tiles: 0, zones: 0 }, block: null })
    })

    await it('does not cut the start of the hero, nor where a door leads', async () => {
      expect(check(0)(boundsAfter(village, { ...NO_CHANGE, left: -2 })).block).toStrictEqual({ kind: 'start' })
      const right = boundsAfter(village, { ...NO_CHANGE, right: -2 })
      expect(check(4)(right).block).toStrictEqual({ kind: 'arrival', from: 'Cave' })
      // The door inside the cut that leads into it goes along, and one that led nowhere before is no reason.
      expect(check(77)(right).block).toBe(null)
    })
  })
}
