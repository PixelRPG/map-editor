import type { Asked } from './asked.ts'
import { tilesOfShape } from './building/written-map.ts'

interface TilesOfPicture {
  readonly columns: number
  readonly rows: number
  /** So many of its rows are above the hero, and nobody walks into those. */
  readonly above: number
}

/** Which tiles of a large picture are in the way, by their numbers: all below its crown, or those somebody named. */
export function solidTiles(asked: Asked, { columns, rows, above }: TilesOfPicture): ReadonlySet<number> {
  const all = Array.from({ length: columns * rows }, (_, i) => i)
  if (typeof asked.value('solid') !== 'string') {
    return new Set(asked.flag('solid') ? all.slice(above * columns) : [])
  }
  const words = asked.neededText('solid')
  const tiles = tilesOfShape(words)
  const beyond = tiles.find(({ x, y }) => x < 0 || y < 0 || x >= columns || y >= rows)
  if (beyond) {
    const size = `rows 0 to ${rows - 1} and columns 0 to ${columns - 1}`
    return asked.refuse('solid', `names row ${beyond.y} column ${beyond.x}, and this picture has ${size} of tiles`)
  }
  if (tiles.some(({ y }) => y < above)) {
    const free = above === 1 ? 'row 0 is' : `rows 0 to ${above - 1} are`
    return asked.refuse('solid', `is "${words}", and ${free} above the hero, who walks behind there`)
  }
  return new Set(tiles.map(({ x, y }) => y * columns + x))
}
