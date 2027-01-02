import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import { type SheetSpan, sheetGridOf } from '@pixelrpg/gjs'
import { SheetBlocks } from './sheet-blocks.ts'

const [COLUMNS, ROWS, TILE] = [4, 2, 16]
const TREE: SheetSpan = { col: 0, row: 0, columns: 2, rows: 2 }

/** A sheet of eight tiles with a dot in each of `drawn`. */
function blocksOf(drawn: readonly number[]): SheetBlocks {
  const [width, height] = [COLUMNS * TILE, ROWS * TILE]
  const pixels = new Uint8Array(width * height * 4)
  for (const id of drawn) {
    const [x, y] = [(id % COLUMNS) * TILE + 5, Math.floor(id / COLUMNS) * TILE + 5]
    pixels[(y * width + x) * 4 + 3] = 255
  }
  const texture = Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(pixels), width * 4)
  const grid = sheetGridOf({ columns: COLUMNS, rows: ROWS, spriteWidth: TILE, spriteHeight: TILE }, width, height)
  return new SheetBlocks(grid, new Array(COLUMNS * ROWS).fill({}), [TREE], texture)
}

export default async () => {
  await describe('the first pictures of a sheet', async () => {
    await it('are whole, also with an empty corner, and no empty tile is among them', async () => {
      const blocks = blocksOf([1, 4, 5, 3, 7])
      expect(blocks.firstPictures(7)).toStrictEqual(['block:0,0,2x2', 'tile:3', 'tile:7'])
      expect(blocks.firstPictures(2)).toStrictEqual(['block:0,0,2x2', 'tile:3'])
    })

    await it('are its tiles as they are while nothing is drawn on it', async () => {
      expect(blocksOf([]).firstPictures(2)).toStrictEqual(['block:0,0,2x2', 'tile:2'])
    })
  })
}
