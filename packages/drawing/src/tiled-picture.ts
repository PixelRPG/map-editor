import type { ChangedPixel, PixelChange } from './change.ts'
import type { Size } from './drawing.ts'
import type { Picture } from './picture.ts'

/** A picture made of several equally large tiles, given row by row, wherever each of them is kept. */
export function joinedPicture(tiles: readonly Picture[], columns: number): Picture {
  const [{ width, height }] = tiles
  const rows = Math.ceil(tiles.length / columns)
  const across = columns * width
  const data = new Uint8Array(across * rows * height * 4)
  tiles.forEach((tile, at) => {
    const { stride = width * 4 } = tile
    const [left, top] = [(at % columns) * width, Math.floor(at / columns) * height]
    for (let y = 0; y < height; y++) {
      data.set(tile.data.subarray(y * stride, y * stride + width * 4), ((top + y) * across + left) * 4)
    }
  })
  return { data, width: across, height: rows * height }
}

/** The tiles of such a picture, row by row. Windows into its pixels, not copies. */
export function tilesOfPicture({ data, width, height, stride = width * 4 }: Picture, tile: Size): Picture[] {
  const columns = Math.floor(width / tile.width)
  return Array.from({ length: columns * Math.floor(height / tile.height) }, (_, at) => {
    const [left, top] = [(at % columns) * tile.width, Math.floor(at / columns) * tile.height]
    return { data: data.subarray(top * stride + left * 4), width: tile.width, height: tile.height, stride }
  })
}

/** What a change to such a picture is for each of its tiles, by their place in it. A tile without a change is not named. */
export function changesByTile(
  { cells }: PixelChange,
  columns: number,
  { width, height }: Size,
): ReadonlyMap<number, PixelChange> {
  const tiles = new Map<number, ChangedPixel[]>()
  for (const [x, y, colour] of cells) {
    const at = Math.floor(y / height) * columns + Math.floor(x / width)
    const own = tiles.get(at) ?? []
    tiles.set(at, own)
    own.push([x % width, y % height, colour])
  }
  return new Map([...tiles].map(([at, own]) => [at, { cells: own }]))
}
