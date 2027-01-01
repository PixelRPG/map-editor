import {
  namedBuildingsOf,
  pictureOfBuilding,
  picturesOfBuildings,
  tilesBesidePictures,
} from '../resource/sheet-building.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { pieceOfSprite } from '../resource/sheet-piece.ts'
import { BuildingFinder, type FoundBuilding } from '../services/find-building.ts'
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
}

/**
 * What is painted there above the ground, from the top down. Two trees side by
 * side are two where the sheet has them as a piece; of other pictures those with
 * one name that touch are one.
 */
export function paintedIn(mapResource: MapResource, area: TileArea): PaintedThing[] {
  const sheetOf = (id: string) => mapResource.getSpriteSetResource(id)?.data
  const finder = new BuildingFinder({
    picturesAt: (x, y) => picturesAt(mapResource, x, y),
    buildingsOf: (id) => {
      const sheet = sheetOf(id)
      return sheet ? namedBuildingsOf(sheet) : []
    },
  })
  const tiles = Array.from({ length: area.columns * area.rows }, (_, i) => ({
    x: area.x + (i % area.columns),
    y: area.y + Math.floor(i / area.columns),
  }))
  const buildings = finder.on(tiles)
  const told = new Set(buildings.flatMap(({ cells }) => cells))
  const cells = tiles.flatMap(({ x, y }) =>
    finder.cellsAt(x, y).flatMap((one): Cell[] => {
      const sheet = told.has(one) ? undefined : sheetOf(one.spriteSetId)
      if (!sheet) return []
      const own = tilesBesidePictures(sheet).get(one.spriteId)
      // A window lies on a wall, which is told.
      if (own === null) return []
      const isBuilding = isOfBuilding(sheet, own ?? one.spriteId)
      // What of a building is not above the hero lies on the ground.
      return one.plane === 'ground' && !isBuilding ? [] : [cellOf(sheet, own ?? one.spriteId, x, y)]
    }),
  )
  const pieces = new Map(cells.flatMap(({ kind, whole }) => (whole ? [[kind, whole] as const] : [])))
  const others = Map.groupBy(
    cells.filter(({ whole }) => !whole),
    ({ kind }) => kind,
  )
  const found = [
    ...buildings.map((one) => buildingThing(one, sheetOf(one.spriteSetId) as SpriteSetData)),
    ...pieces.values(),
    ...[...others.values()].flatMap(touching),
  ]
  return found.sort((a, b) => a.from[1] - b.from[1] || a.from[0] - b.from[0])
}

const isOfBuilding = (sheet: SpriteSetData, spriteId: number): boolean => {
  const piece = pieceOfSprite(sheet, spriteId)?.piece
  return !!piece && picturesOfBuildings(sheet).has(piece)
}

/** A building with the box around it; of one that is a picture too, what at its foot has a name of its own. */
export function buildingThing(
  { name, plan, area, cells }: Pick<FoundBuilding, 'name' | 'plan' | 'area' | 'cells'>,
  sheet: SpriteSetData,
): PaintedThing {
  const picture = pictureOfBuilding(sheet, plan)
  const names = new Set(picture ? namesInPiece(sheet.sprites, picture).parts.map((part) => part.name) : [])
  const [foot, beside] = [area.y + area.rows - 1, tilesBesidePictures(sheet)]
  const parts = cells.flatMap(({ x, y, spriteId }): PaintedPart[] => {
    const drawn = beside.get(spriteId) ?? spriteId
    const called = y === foot && sheet.sprites.find(({ id }) => id === drawn)?.name
    return called && names.has(called) ? [{ name: called, x, y }] : []
  })
  return {
    name,
    from: [area.x, area.y],
    to: [area.x + area.columns - 1, foot],
    ...(parts.length > 0 ? { parts } : {}),
  }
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
  // What is left of a building is as big as it is, and not as its picture.
  if (picturesOfBuildings(sheet).has(pieces[index])) return { x, y, name: called, kind: `${id}:${index}` }
  const whole = there.length > 0 ? { ...box, parts: there } : box
  return { x, y, name, whole, kind: `${id}:${index}:${left},${top}` }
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
