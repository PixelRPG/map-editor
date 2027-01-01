import { picturesOfBuildings, tilesBesidePictures } from '../resource/sheet-building.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { picturesAt } from '../services/tile-surface.ts'
import type { SheetPiece, SpriteSetData } from '../types/data/index.ts'
import type { TileArea } from './tile-area.ts'

/** Something painted on the map that stands on the ground: a house, a tree, a table. */
export interface PaintedThing {
  /** As its sheet calls it; `null` where that has no name for it. */
  readonly name: string | null
  /** The corners of the box around it; it may go on beyond the part one looks at. */
  readonly from: readonly [x: number, y: number]
  readonly to: readonly [x: number, y: number]
  /** What at its foot has a name of its own: the door of a house. */
  readonly parts?: readonly PaintedPart[]
}

/** A tile of a {@link PaintedThing} that its sheet calls something else. */
export interface PaintedPart {
  readonly name: string
  readonly x: number
  readonly y: number
}

interface Cell {
  readonly x: number
  readonly y: number
  /** What it has in common with the other cells of its thing. */
  readonly kind: string
  readonly name: string | null
  /** The whole of it, where the sheet says which cells belong together. */
  readonly whole?: PaintedThing
  /** What the cells of one building have in common: it is as big as somebody made it, and `whole` only its smallest size. */
  readonly building?: string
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
        // What of a building is not above the hero lies on the ground.
        if (!sheet || (plane === 'ground' && picturesOfBuildings(sheet).size === 0)) continue
        const own = tilesBesidePictures(sheet).get(spriteId)
        // A window lies on a wall, which is told.
        if (own === null) continue
        const cell = cellOf(sheet, own ?? spriteId, x, y)
        if (plane !== 'ground' || cell.building) cells.push(cell)
      }
    }
  }
  const pieces = new Map(
    cells.flatMap(({ kind, whole, building }) => (whole && !building ? [[kind, whole] as const] : [])),
  )
  const buildings = Map.groupBy(
    cells.filter(({ building }) => building),
    ({ building }) => building,
  )
  const others = Map.groupBy(
    cells.filter(({ whole }) => !whole),
    ({ kind }) => kind,
  )
  const built = [...buildings.values()].flatMap((some) => asBuilt(some.flatMap(({ whole }) => whole ?? [])))
  const found = [...pieces.values(), ...built, ...[...others.values()].flatMap(touching)]
  return found.sort((a, b) => a.from[1] - b.from[1] || a.from[0] - b.from[0])
}

/**
 * The buildings that `all` are parts of, all of one picture: each tile of a
 * building that grew belongs to a smallest size somewhere in it, and those lie on each other.
 */
export function asBuilt<T extends Pick<PaintedThing, 'from' | 'to'>>(all: readonly T[]): T[] {
  const liesOn = (a: T, b: T) =>
    [0, 1].every((side) => a.from[side as 0 | 1] <= b.to[side as 0 | 1] && b.from[side as 0 | 1] <= a.to[side as 0 | 1])
  return all.reduce<T[]>((built, one) => {
    const touched = built.filter((other) => liesOn(one, other))
    const whole = [one, ...touched]
    const corner = (at: 'from' | 'to', pick: (...numbers: number[]) => number) =>
      [0, 1].map((side) => pick(...whole.map((it) => it[at][side as 0 | 1]))) as [number, number]
    return [
      ...built.filter((other) => !touched.includes(other)),
      { ...one, from: corner('from', Math.min), to: corner('to', Math.max) },
    ]
  }, [])
}

function cellOf(sheet: SpriteSetData, spriteId: number, x: number, y: number): Cell {
  const { id, sprites, pieces = [] } = sheet
  const sprite = sprites.find((one) => one.id === spriteId)
  const name = sprite?.name ?? null
  const index = pieces.findIndex(
    ({ col, row, columns, rows }) =>
      sprite && sprite.col >= col && sprite.col < col + columns && sprite.row >= row && sprite.row < row + rows,
  )
  if (!sprite || index < 0) return { x, y, name, kind: `${id}:${name}` }
  const { col, row, columns, rows } = pieces[index]
  const [left, top] = [x - (sprite.col - col), y - (sprite.row - row)]
  const { name: called, parts } = namesInPiece(sprites, pieces[index])
  const box = { name: called, from: [left, top], to: [left + columns - 1, top + rows - 1] } as const
  const there = parts.map((part) => ({ ...part, x: left + part.x, y: top + part.y }))
  const whole = there.length > 0 ? { ...box, parts: there } : box
  const isBuilding = picturesOfBuildings(sheet).has(pieces[index])
  return {
    ...{ x, y, name, whole },
    kind: `${id}:${index}:${left},${top}`,
    ...(isBuilding ? { building: `${id}:${index}` } : {}),
  }
}

/** What a picture of several tiles is called, and what at its foot has another name, counted from its top left tile. */
export function namesInPiece(
  sprites: SpriteSetData['sprites'],
  { col, row, columns, rows }: SheetPiece,
): { readonly name: string | null; readonly parts: readonly PaintedPart[] } {
  const named = sprites.flatMap((sprite) => {
    const [x, y] = [sprite.col - col, sprite.row - row]
    const isIn = x >= 0 && x < columns && y >= 0 && y < rows
    return isIn && sprite.name ? [{ name: sprite.name, x, y }] : []
  })
  const [most] = [...Map.groupBy(named, ({ name }) => name).entries()].sort(([, a], [, b]) => b.length - a.length)
  const name = most?.[0] ?? null
  return { name, parts: named.filter((one) => one.y === rows - 1 && one.name !== name) }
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
