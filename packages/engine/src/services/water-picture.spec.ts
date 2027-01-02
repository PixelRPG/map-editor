/** Where there is water on a map: by what a tile says, and within it by what one sees. */

import { describe, expect, it } from '@gjsify/unit'
import { ImageSource, Scene, Sprite } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapData } from '../types/data/index.ts'
import { isOpenWater } from './open-water.ts'
import { waterPicture } from './water-picture.ts'

/** Deep water, a shore whose upper left half is grass, a well of stone with an opening, a lake of lava. */
const [WATER, SHORE, WELL, LAVA, BRIDGE, ROCK, LILY, LEAVES, DEEP_WELL, PILLAR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const SIZE = 16
const BLUE = '#48a8e0'
/** Nothing stands anywhere. */
const EMPTY = new Scene()
const PAINT: Record<number, (x: number, y: number) => string | null> = {
  [WATER]: () => BLUE,
  [SHORE]: (x, y) => (y < 8 ? '#70b850' : x === 0 ? '#e8e0a0' : BLUE),
  [WELL]: (x, y) => (x >= 4 && x < 12 && y >= 2 && y < 8 ? BLUE : '#808890'),
  [LAVA]: () => '#e04020',
  [BRIDGE]: () => '#a06830',
  [ROCK]: () => '#606060',
  [LILY]: (x, y) => (x < 4 && y < 4 ? '#40a040' : null),
  [LEAVES]: () => '#208020',
  // The dark wall inside is as blue as the water, more violet above and only darker below, and the opening goes on a little on the next tile.
  [DEEP_WELL]: (x, y) => (x < 4 || y < 2 || y >= 12 ? '#808890' : y < 4 ? '#30386a' : y < 6 ? '#1c3c58' : BLUE),
  // Water all round a pillar.
  [PILLAR]: (x, y) => (x >= 4 && x < 12 && y < 12 ? '#808890' : BLUE),
}
const SAYS: Record<number, object> = {
  [WATER]: { tileProperties: { surface: 'water', walkable: false }, solid: true },
  [SHORE]: { tileProperties: { surface: 'water', walkable: true } },
  [WELL]: { tileProperties: { surface: 'water', walkable: false }, solid: true },
  [LAVA]: { tileProperties: { surface: 'water', walkable: true } },
  [BRIDGE]: { tileProperties: { surface: 'wood', walkable: true } },
  [ROCK]: { solid: true },
  [LEAVES]: { solid: true },
  [DEEP_WELL]: { tileProperties: { surface: 'water' }, solid: true },
  [PILLAR]: { tileProperties: { surface: 'water' }, solid: true },
}

function sheet() {
  const ids = Object.keys(PAINT).map(Number)
  if (typeof document === 'undefined') return { ids, sprites: {} }
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  Object.assign(canvas, { width: ids.length * SIZE, height: SIZE })
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D
  for (const id of ids)
    for (let at = 0; at < SIZE * SIZE; at++) {
      const [x, y] = [at % SIZE, Math.floor(at / SIZE)]
      const colour = PAINT[id](x, y)
      if (!colour) continue
      pen.fillStyle = colour
      pen.fillRect(id * SIZE + x, y, 1, 1)
    }
  const image = new ImageSource('painted.png')
  Object.defineProperties(image, { isLoaded: { value: true }, image: { value: canvas } })
  const view = (id: number) => ({ x: id * SIZE, y: 0, width: SIZE, height: SIZE })
  return { ids, sprites: Object.fromEntries(ids.map((id) => [id, new Sprite({ image, sourceView: view(id) })])) }
}

/** One row of tiles, each with what lies on it from below. */
function row(...tiles: readonly (readonly number[])[]): MapResource {
  const { ids, sprites } = sheet()
  const on = (plane: string, which: (id: number) => boolean) => ({
    ...{ id: plane, name: plane, visible: true, plane },
    sprites: tiles.flatMap((all, x) => all.filter(which).map((spriteId) => ({ x, y: 0, spriteSetId: 's', spriteId }))),
  })
  const layers = [on('ground', (id) => id !== LEAVES), on('overlay', (id) => id === LEAVES)]
  return {
    mapData: { columns: tiles.length, rows: 1, tileWidth: SIZE, tileHeight: SIZE, layers } as unknown as MapData,
    getSpriteSetResource: () => ({ sprites, data: { sprites: ids.map((id) => ({ id, ...SAYS[id] })) } }),
    getTileMapForLayer: () => undefined,
  } as unknown as MapResource
}

export default async () => {
  await describe('open water', async () => {
    await it('is what says so, whether it is a wall or not, and neither below a bridge nor below a rock', async () => {
      const map = row([WATER], [SHORE], [WATER, BRIDGE], [WATER, ROCK], [WATER, LILY], [WATER, LEAVES], [BRIDGE], [])
      const wet = Array.from({ length: 8 }, (_, tileX) => isOpenWater(EMPTY, map, { tileX, tileY: 0 }))
      expect(wet).toStrictEqual([true, true, false, false, true, true, false, false])
      expect([-1, 8].map((tileX) => isOpenWater(EMPTY, map, { tileX, tileY: 0 }))).toStrictEqual([false, false])
    })
  })

  await describe('the water one sees', async () => {
    if (typeof document === 'undefined') {
      await it.skip('needs a canvas')
      return
    }

    await it('ends where the grass begins, and what lies on it is none', async () => {
      const { isWater } = waterPicture(EMPTY, row([WATER], [SHORE], [WATER, BRIDGE], [WATER, LILY]))
      expect([isWater(3, 2), isWater(16 + 8, 2), isWater(16 + 8, 12), isWater(16, 12)]).toStrictEqual([
        true,
        false,
        true,
        false,
      ])
      expect([isWater(32 + 8, 8), isWater(48 + 2, 2), isWater(48 + 8, 8)]).toStrictEqual([false, false, true])
      expect([isWater(-1, 2), isWater(4, -1), isWater(64, 2)]).toStrictEqual([false, false, false])
    })

    await it('has its line in the middle of it, a little below', async () => {
      const { lineOn } = waterPicture(EMPTY, row([WATER], [SHORE], [WELL]))
      const lines = [0, 1, 2].map((tileX) => lineOn({ tileX, tileY: 0 }))
      expect(lines).toStrictEqual([
        { x: 8, y: 11 },
        { x: 16 + 9, y: 13 },
        { x: 32 + 8, y: 5 },
      ])
    })

    await it('is not the dark wall inside a well, and has room on both sides where there is some', async () => {
      const { isWater, lineOn } = waterPicture(EMPTY, row([DEEP_WELL], [WATER]))
      expect([3, 4, 6].map((y) => isWater(8, y))).toStrictEqual([false, false, true])
      expect(isWater(2, 8)).toBe(false)
      // The middle of this tile alone is 10: there it would lie on the rim.
      expect(lineOn({ tileX: 0, tileY: 0 }).x).toBe(12)
    })

    await it('is beside a pillar and never on it', async () => {
      const { isWater, lineOn } = waterPicture(EMPTY, row([WATER], [PILLAR], [WATER]))
      const { x, y } = lineOn({ tileX: 1, tileY: 0 })
      expect([isWater(x, y), isWater(x - 7, y), isWater(x + 7, y)]).toStrictEqual([true, true, true])
    })

    await it('is all of a tile whose picture has another colour', async () => {
      const { isWater, lineOn } = waterPicture(EMPTY, row([LAVA]))
      expect([isWater(0, 0), isWater(15, 15), lineOn({ tileX: 0, tileY: 0 })]).toStrictEqual([
        true,
        true,
        { x: 8, y: 11 },
      ])
    })
  })
}
