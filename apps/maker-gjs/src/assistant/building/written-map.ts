import { type Place, placesOf } from '@pixelrpg/drawing'

import { refuse, shown } from './faults.ts'
import type { Tile } from './map-canvas.ts'

/** A letter somebody wrote, and where it is on the map. */
export interface WrittenTile extends Tile {
  readonly letter: string
}

const NUMBERED = /^\s*(-?\d+)\| ?(.*)$/
const HEAD = /^\s*-?\d+(\s+-?\d+)*\s*$/
const AT = /^\s*row (-?\d+),? column (-?\d+)\s*$/i
const AT_OTHERWISE = /^\s*column (-?\d+),? row (-?\d+)\s*$/i
/** So many letters stand together in what look_at_place shows. */
const GROUP = 8

/** A place as "row 3 column 4", in either order. */
export function tileAsked(text: string, at: string): Tile {
  const [, row, column] = AT.exec(text) ?? []
  if (row !== undefined) return { x: Number(column), y: Number(row) }
  const [, x, y] = AT_OTHERWISE.exec(text) ?? []
  return x !== undefined ? { x: Number(x), y: Number(y) } : refuse(at, `expected "row 3 column 4", not ${shown(text)}`)
}

interface Block {
  readonly rows: readonly string[]
  /** The tile of the first letter; not needed where the rows have their numbers. */
  readonly from?: Tile
  /** Where the map begins, for a block as wide as the map. */
  readonly map: { readonly left: number; readonly top: number; readonly columns: number }
}

/**
 * The letters of a block with their tiles. Rows are taken as they were sent to
 * draw them, and as look_at_place shows them: with the numbers of the columns
 * above, of the row in front, and a gap after every eight.
 */
export function lettersWritten({ rows: written, from, map }: Block, at: string): WrittenTile[] {
  const lines = written.flatMap((text) => text.replaceAll(/^\n+|\n+$/g, '').split('\n'))
  const isNumbered = lines.some((line) => NUMBERED.test(line))
  const head = isNumbered && HEAD.test(lines[0]) ? lines[0] : undefined
  const rows = head === undefined ? lines : lines.slice(1)
  if (!isNumbered) {
    const isWhole = rows.every(({ length }) => length === map.columns)
    if (!from && !isWhole) return refuse(at, 'needs "at", the place of its first letter, as "row 3 column 4"')
    const { x, y } = from ?? { x: map.left, y: map.top }
    return rows.flatMap((row, i) => [...row].map((letter, c) => ({ letter, x: x + c, y: y + i })))
  }
  const read = rows.map((row) => {
    const [, number, letters] = NUMBERED.exec(row) ?? []
    return number === undefined
      ? refuse(at, `has a row without a number: ${shown(row)}`)
      : { y: Number(number), letters }
  })
  const left = head === undefined ? undefined : Number(/-?\d+/.exec(head)?.[0])
  if (from && ((left !== undefined && left !== from.x) || read[0]?.y !== from.y)) {
    const there = `row ${read[0]?.y} column ${left ?? from.x}`
    return refuse(at, `begins at row ${from.y} column ${from.x} by its "at" and at ${there} by its numbers`)
  }
  const isWhole = read.every(({ letters }) => withoutGaps(letters).length === map.columns)
  const x =
    left ?? from?.x ?? (isWhole ? map.left : refuse(at, 'needs the line with the numbers of the columns, or "at"'))
  return read.flatMap(({ y, letters }) => [...withoutGaps(letters)].map((letter, c) => ({ letter, x: x + c, y })))
}

function withoutGaps(row: string): string {
  const isGap = (_: string, i: number) => i % (GROUP + 1) === GROUP
  const letters = [...row]
  return letters.filter(isGap).every((letter) => letter === ' ') ? letters.filter((_, i) => !isGap(_, i)).join('') : row
}

const AREA = /^row (-?\d+(?:--?\d+)?),? column (-?\d+(?:--?\d+)?)$/
const AREA_OTHERWISE = /^columns? (-?\d+(?:--?\d+)?),? rows? (-?\d+(?:--?\d+)?)$/

/** The tiles of a shape, written as in "draw". An area by itself is a box. */
export function tilesOfShape(words: string): Tile[] {
  const text = words.trim().toLowerCase().replaceAll(/\s+/g, ' ')
  const [, rows, columns] = AREA.exec(text.replace('rows ', 'row ').replace('columns ', 'column ')) ?? []
  const [, across, down] = AREA_OTHERWISE.exec(text) ?? []
  const area = rows ? `box row ${rows} column ${columns}` : across ? `box row ${down} column ${across}` : text
  const seen = new Map<string, Place>(placesOf(area).map((place) => [`${place.column},${place.row}`, place]))
  return [...seen.values()].map(({ row, column }) => ({ x: column, y: row }))
}

/** `row 3-8 column 4-11` around some tiles, and the same as two corners: a model reads either. */
export function areaWords(tiles: readonly Tile[]): string {
  const { left, right, top, bottom } = boxAround(tiles)
  const range = (from: number, to: number) => (from === to ? `${from}` : `${from}-${to}`)
  const corners = left === right && top === bottom ? `${left},${top}` : `${left},${top} to ${right},${bottom}`
  return `row ${range(top, bottom)} column ${range(left, right)} (${corners})`
}

export function boxAround(tiles: readonly Tile[]) {
  const [xs, ys] = [tiles.map(({ x }) => x), tiles.map(({ y }) => y)]
  // Not with a spread: a map has more tiles than a call takes values.
  const least = (all: number[]) => all.reduce((a, b) => Math.min(a, b))
  const most = (all: number[]) => all.reduce((a, b) => Math.max(a, b))
  return { left: least(xs), right: most(xs), top: least(ys), bottom: most(ys) }
}

/**
 * Where a picture of several tiles goes when its tiles are marked: once for
 * each whole one that fits among the marks, from the top left on. Where none
 * does, its top left tile is at the first mark, and along a single row of marks
 * it goes on side by side: a wall, a hedge.
 */
export function originsIn(marked: readonly Tile[], { columns, rows }: { columns: number; rows: number }): Tile[] {
  const key = ({ x, y }: Tile) => `${x},${y}`
  const inOrder = marked.toSorted((a, b) => a.y - b.y || a.x - b.x)
  const left = new Map(inOrder.map((tile) => [key(tile), tile]))
  const cellsOf = ({ x, y }: Tile) =>
    Array.from({ length: columns * rows }, (_, i) => ({ x: x + (i % columns), y: y + Math.floor(i / columns) }))
  const groups = groupsOf(inOrder, key)
  return groups.flatMap((group) => {
    const origins: Tile[] = []
    for (const tile of group) {
      const cells = cellsOf(tile).map(key)
      if (!cells.every((one) => left.has(one))) continue
      for (const one of cells) left.delete(one)
      origins.push(tile)
    }
    if (origins.length > 0) return origins
    const [first] = group
    const isRow = group.every(({ y }) => y === first.y)
    const times = isRow ? Math.max(1, Math.floor(group.length / columns)) : 1
    return Array.from({ length: times }, (_, i) => ({ x: first.x + i * columns, y: first.y }))
  })
}

/** Tiles that touch at a side, together, each group from the top left on. */
function groupsOf(inOrder: readonly Tile[], key: (tile: Tile) => string): Tile[][] {
  const left = new Map(inOrder.map((tile) => [key(tile), tile]))
  const groups: Tile[][] = []
  for (const first of inOrder) {
    if (!left.delete(key(first))) continue
    const group = [first]
    // Grows while it is read.
    for (const { x, y } of group) {
      for (const beside of [
        { x: x + 1, y },
        { x: x - 1, y },
        { x, y: y + 1 },
        { x, y: y - 1 },
      ]) {
        if (left.delete(key(beside))) group.push(beside)
      }
    }
    groups.push(group.sort((a, b) => a.y - b.y || a.x - b.x))
  }
  return groups
}
