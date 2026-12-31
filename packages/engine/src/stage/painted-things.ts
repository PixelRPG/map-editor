import type { MapResource } from '../resource/MapResource.ts'
import { picturesAt } from '../services/tile-surface.ts'
import type { SpriteSetData } from '../types/data/index.ts'
import type { TileArea } from './tile-area.ts'

/** Something painted on the map that stands on the ground: a house, a tree, a table. */
export interface PaintedThing {
  /** As its sheet calls it; `null` where that has no name for it. */
  readonly name: string | null
  /** The corners of the box around it; it may go on beyond the part one looks at. */
  readonly from: readonly [x: number, y: number]
  readonly to: readonly [x: number, y: number]
}

interface Cell {
  readonly x: number
  readonly y: number
  /** What it has in common with the other cells of its thing. */
  readonly kind: string
  readonly name: string | null
  /** The whole of it, where the sheet says which cells belong together. */
  readonly whole?: PaintedThing
}

/**
 * What is painted there above the ground, from the top down. Two trees side by
 * side are two where the sheet has them as a piece; of other pictures those with
 * one name that touch are one.
 */
export function paintedIn(mapResource: MapResource, area: TileArea): PaintedThing[] {
  const cells: Cell[] = []
  for (let y = area.y; y < area.y + area.rows; y++) {
    for (let x = area.x; x < area.x + area.columns; x++) {
      for (const { plane, spriteSetId, spriteId } of picturesAt(mapResource, x, y)) {
        const sheet = mapResource.getSpriteSetResource(spriteSetId)?.data
        if (plane !== 'ground' && sheet) cells.push(cellOf(sheet, spriteId, x, y))
      }
    }
  }
  const pieces = new Map(cells.flatMap(({ kind, whole }) => (whole ? [[kind, whole] as const] : [])))
  const others = Map.groupBy(
    cells.filter(({ whole }) => !whole),
    ({ kind }) => kind,
  )
  const found = [...pieces.values(), ...[...others.values()].flatMap(touching)]
  return found.sort((a, b) => a.from[1] - b.from[1] || a.from[0] - b.from[0])
}

function cellOf({ id, sprites, pieces = [] }: SpriteSetData, spriteId: number, x: number, y: number): Cell {
  const sprite = sprites.find((one) => one.id === spriteId)
  const name = sprite?.name ?? null
  const index = pieces.findIndex(
    ({ col, row, columns, rows }) =>
      sprite && sprite.col >= col && sprite.col < col + columns && sprite.row >= row && sprite.row < row + rows,
  )
  if (!sprite || index < 0) return { x, y, name, kind: `${id}:${name}` }
  const { col, row, columns, rows } = pieces[index]
  const [left, top] = [x - (sprite.col - col), y - (sprite.row - row)]
  const whole = { name, from: [left, top], to: [left + columns - 1, top + rows - 1] } as const
  return { x, y, name, kind: `${id}:${index}:${left},${top}`, whole }
}

/** Cells of one kind, those together that touch at a side. */
function touching(cells: readonly Cell[]): PaintedThing[] {
  const left = new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell]))
  const found: PaintedThing[] = []
  for (const [key, first] of left) {
    left.delete(key)
    const together = new Set([first])
    // Grows while it is read.
    for (const { x, y } of together) {
      for (const beside of [`${x + 1},${y}`, `${x - 1},${y}`, `${x},${y + 1}`, `${x},${y - 1}`]) {
        const next = left.get(beside)
        if (!next) continue
        left.delete(beside)
        together.add(next)
      }
    }
    const [xs, ys] = [[...together].map(({ x }) => x), [...together].map(({ y }) => y)]
    found.push({ name: first.name, from: [Math.min(...xs), Math.min(...ys)], to: [Math.max(...xs), Math.max(...ys)] })
  }
  return found
}
