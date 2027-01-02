import {
  changesCarried,
  isSamePicture,
  joinedPicture,
  likelyDoor,
  type LikelyTurns,
  likelyTaller,
  likelyWider,
  type Picture,
  pulledLine,
  type Size,
  type TileOfPicture,
  tilesOfPicture,
} from '@pixelrpg/drawing'
import { type BuildingPlan, type SheetBuilding, type SheetBuildingColours, smallestSize } from '@pixelrpg/engine'

import { planOfPicture, tilesInSize, type Steps } from './growing-picture.ts'
import { looksOf, type PulledLooks } from './pulled-looks.ts'

/**
 * A picture somebody drew that gets larger as they pull it, while they say how. `plan` counts through `tiles`: first
 * those of the picture, row by row, then the pieces beside it, each one tile wide and as high as the picture.
 */
export interface PulledPicture {
  readonly plan: BuildingPlan
  readonly tiles: readonly Picture[]
  /** The other colours there are of it. */
  readonly looks?: PulledLooks
}

const range = (length: number) => Array.from({ length }, (_, i) => i)
const ownColumns = ({ plan }: PulledPicture) => plan.columns ?? range(plan.tiles[0][0].length)

/** Where pieces are wanted, and the line of dots each is made of: beside the door, or in the middle where there is none. */
function missingPieces(columns: number, tile: Size, door: TileOfPicture | null) {
  const middle = Math.floor(columns / 2)
  // Before this column, and made of its left neighbour's last line or of its own first one.
  const borders = door
    ? [
        { before: door.x, line: door.x * tile.width - 1 },
        { before: door.x + 1, line: (door.x + 1) * tile.width },
      ]
    : [{ before: middle, line: middle * tile.width - 1 }]
  return borders.filter(({ before }) => before > 0 && before < columns)
}

/**
 * How `picture` probably gets larger. Where none of its columns fits, as in the hut of three tiles everybody
 * draws, pieces are painted for it: the picture itself stays as it is.
 */
export function guessedPull(
  picture: Picture,
  tile: Size,
  above = 0,
  door: TileOfPicture | null = likelyDoor(picture, tile),
): PulledPicture {
  const size = { columns: picture.width / tile.width, rows: picture.height / tile.height, above }
  const wider = likelyWider(picture, tile, door ? [door.x] : [])
  const taller = likelyTaller(picture, tile, door ? [door.y] : [])
  const plan = planOfPicture(size, { wider, taller, ...(door && { door }) })
  const whole = { plan, tiles: tilesOfPicture(picture, tile) }
  const missing = wider.length > 0 ? [] : missingPieces(size.columns, tile, door)
  if (missing.length === 0) return whole
  const pieces = missing.map(({ line }) => pulledLine(picture, line, tile.width))
  const added = missing.map(({ before }, i) => before + i)
  const columns = range(size.columns).map((x) => x + missing.filter(({ before }) => before <= x).length)
  const tiles = range(size.rows).map((y) =>
    range(size.columns + missing.length).map((x) =>
      added.includes(x) ? size.rows * (size.columns + added.indexOf(x)) + y : y * size.columns + columns.indexOf(x),
    ),
  )
  return {
    plan: { ...plan, tiles: [tiles], columns, wider: added, ...(door && { door: { x: columns[door.x], y: door.y } }) },
    tiles: [...whole.tiles, ...pieces.flatMap((piece) => tilesOfPicture(piece, tile))],
  }
}

/** Whether the page can show all there is to `building`: a room, windows and parts with colours of their own are more than it knows. */
export function isPlainPull({ tiles, inside, rows, windows, mixed, colours = [] }: BuildingPlan): boolean {
  const isPlain = tiles.length === 1 && !tiles[0].flat().includes(-1)
  return isPlain && !inside && !rows && !windows && !mixed?.length && colours.length <= 1
}

/** The numbers on the sheet of the tiles `building` is drawn with, in the order of {@link PulledPicture.tiles}: `own` are those of its picture. */
export const idsOfPull = ({ tiles }: SheetBuilding, own: readonly number[]): number[] => [
  ...new Set([...own, ...tiles[0].flat()]),
]

/** What gets larger already: `pictures` are all its tiles by their numbers on the sheet, `own` the numbers of its picture. */
export function pullOf(
  building: SheetBuilding,
  own: readonly number[],
  pictures: ReadonlyMap<number, Picture>,
): PulledPicture | null {
  const { name: _name, words: _words, colours: _colours, ...plan } = building
  const ids = idsOfPull(building, own)
  const tiles = ids.flatMap((id) => pictures.get(id) ?? [])
  if (tiles.length < ids.length) return null
  const pulled = { plan: { ...plan, tiles: [plan.tiles[0].map((row) => row.map((id) => ids.indexOf(id)))] }, tiles }
  const looks = looksOf(building, pulled, ids, pictures)
  return looks ? { ...pulled, looks } : pulled
}

/** Let a column come again, or only once; none with the door in it. */
export const withColumn = (pulled: PulledPicture, column: number): PulledPicture =>
  column === pulled.plan.door?.x
    ? pulled
    : { ...pulled, plan: { ...pulled.plan, wider: toggled(pulled.plan.wider, column) } }

export const withRow = (pulled: PulledPicture, row: number): PulledPicture =>
  row === pulled.plan.door?.y
    ? pulled
    : { ...pulled, plan: { ...pulled.plan, taller: toggled(pulled.plan.taller, row) } }

/** The door is at `at`, or nowhere where it was there already. It comes once, so its column and row do. */
export function withDoor(pulled: PulledPicture, at: TileOfPicture): PulledPicture {
  const { door, wider = [], taller = [], ...plan } = pulled.plan
  if (!ownColumns(pulled).includes(at.x)) return pulled
  if (door?.x === at.x && door.y === at.y) return { ...pulled, plan: { ...plan, wider, taller } }
  const not = (one: number) => (other: number) => other !== one
  return { ...pulled, plan: { ...plan, wider: wider.filter(not(at.x)), taller: taller.filter(not(at.y)), door: at } }
}

const toggled = (all: readonly number[] = [], one: number): number[] =>
  all.includes(one) ? all.filter((other) => other !== one) : [...all, one].sort((a, b) => a - b)

export const getsLarger = ({ plan }: PulledPicture): boolean => !!plan.wider?.length || !!plan.taller?.length

/** The columns its smallest size does not show. */
function moreColumns(pulled: PulledPicture): number[] {
  const own = new Set(ownColumns(pulled))
  return range(pulled.plan.tiles[0][0].length).filter((column) => !own.has(column))
}

/** Whether a column is one of the picture itself once more. */
const isOfPicture = ({ plan }: PulledPicture, column: number) => {
  const { columns, rows } = smallestSize(plan)
  return plan.tiles[0][0][column] < columns * rows
}

/** The columns that are pieces beside the picture, and those of them in use. */
export function piecesOf(pulled: PulledPicture) {
  const all = moreColumns(pulled).filter((column) => !isOfPicture(pulled, column))
  return { all, used: all.filter((column) => pulled.plan.wider?.includes(column)) }
}

/** Whether a wall and a window of the picture take turns as it gets wider. */
export const takesTurns = (pulled: PulledPicture): boolean =>
  moreColumns(pulled).some((column) => isOfPicture(pulled, column) && pulled.plan.wider?.includes(column))

/**
 * The same picture, where a plain wall and the window come again together, right behind the window: the smallest size is
 * as it was. Columns are those of the picture. No new tile is needed, so a look and a later stroke are in them, too.
 */
export function withTurns(pulled: PulledPicture, { window, wall }: LikelyTurns): PulledPicture {
  const own = ownColumns(pulled)
  const { door, columns: _columns, ...plan } = pulled.plan
  const order = range(own.length).flatMap((x) => (x === window ? [x, wall, x] : [x]))
  const at = (x: number) => (x > window ? x + 2 : x)
  const { columns, rows } = smallestSize(pulled.plan)
  return {
    ...pulled,
    plan: {
      ...plan,
      tiles: [pulled.plan.tiles[0].map((row) => order.map((x) => row[own[x]]))],
      columns: range(own.length).map(at),
      wider: [window + 1, window + 2],
      ...(door && { door: { ...door, x: at(own.indexOf(door.x)) } }),
    },
    tiles: pulled.tiles.slice(0, columns * rows),
  }
}

/** Every column once, the pieces among them. */
export function wholeDrawing({ plan, tiles }: PulledPicture): Picture {
  const [rows] = plan.tiles
  return joinedPicture(
    rows.flat().map((at) => tiles[at]),
    rows[0].length,
  )
}

/** The picture itself. */
export const ownPicture = (pulled: PulledPicture): Picture => {
  const { columns, rows } = smallestSize(pulled.plan)
  return joinedPicture(pulled.tiles.slice(0, columns * rows), columns)
}

/** What one sees of it, so many steps larger. */
export function pulledTo({ plan, tiles }: PulledPicture, steps: Steps): Picture {
  const { columns, cells } = tilesInSize(plan, steps)
  return joinedPicture(
    cells.map(([at]) => tiles[at]),
    columns,
  )
}

/** One of its pieces. */
export const pieceAt = ({ plan, tiles }: PulledPicture, column: number): Picture =>
  joinedPicture(
    plan.tiles[0].map((row) => tiles[row[column]]),
    1,
  )

/** With other pictures for some of its pieces, by their column. */
export function withPieces(pulled: PulledPicture, pieces: ReadonlyMap<number, Picture>): PulledPicture {
  const next = [...pulled.tiles]
  for (const [column, picture] of pieces) {
    const [{ width, height }] = pulled.tiles
    tilesOfPicture(picture, { width, height }).forEach((tile, y) => {
      next[pulled.plan.tiles[0][y][column]] = tile
    })
  }
  return { ...pulled, tiles: next }
}

/** The lines of dots beside the piece at `column`, one of which the app makes it of. */
function linesBeside(pulled: PulledPicture, column: number): number[] {
  const own = ownColumns(pulled)
  const right = own.findIndex((one) => one > column)
  const border = (right < 0 ? own.length : right) * pulled.tiles[0].width
  return [border - 1, border].filter((x) => x >= 0 && x < own.length * pulled.tiles[0].width)
}

/** The line of `old` the piece at `column` was made of, `undefined` for one somebody drew on. */
function lineOf(pulled: PulledPicture, column: number, old: Picture): number | undefined {
  const now = pieceAt(pulled, column)
  return linesBeside(pulled, column).find((x) => isSamePicture(pulledLine(old, x, now.width), now))
}

/** Whether all pieces beside it are as the app paints them for this picture. */
export const arePiecesOfApp = (pulled: PulledPicture): boolean => {
  const own = ownPicture(pulled)
  return piecesOf(pulled).all.every((column) => lineOf(pulled, column, own) !== undefined)
}

/**
 * The same with `picture` as it is now, in all its looks. A piece the app made of the old picture is made anew of the same line;
 * one somebody drew on stays.
 */
export function redrawn(pulled: PulledPicture, picture: Picture): PulledPicture {
  const [tile] = pulled.tiles
  const old = ownPicture(pulled)
  const pieces = piecesOf(pulled).all.flatMap((column) => {
    const line = lineOf(pulled, column, old)
    return line === undefined ? [] : [[column, pulledLine(picture, line, tile.width)] as const]
  })
  const own = tilesOfPicture(picture, tile)
  const looks = pulled.looks && {
    ...pulled.looks,
    all: pulled.looks.all.map((look) => ({ ...look, changes: changesCarried(look.changes, old, picture) })),
  }
  const next = { ...pulled, tiles: [...own, ...pulled.tiles.slice(own.length)], ...(looks && { looks }) }
  return withPieces(next, new Map(pieces))
}

/** Without the columns nobody wanted beside its picture, as it is kept. */
export function trimmed(pulled: PulledPicture): PulledPicture {
  const { plan, tiles, looks } = pulled
  const all = moreColumns(pulled)
  const used = all.filter((column) => plan.wider?.includes(column))
  if (used.length === all.length) return pulled
  const left = range(plan.tiles[0][0].length).filter((column) => !all.includes(column) || used.includes(column))
  const moved = (columns: readonly number[] = []) => columns.flatMap((x) => (left.includes(x) ? [left.indexOf(x)] : []))
  const drawing = plan.tiles[0].map((row) => left.map((column) => row[column]))
  const kept = [...new Set(drawing.flat())].sort((a, b) => a - b)
  const { columns, door, ...rest } = plan
  return {
    plan: {
      ...rest,
      tiles: [drawing.map((row) => row.map((at) => kept.indexOf(at)))],
      wider: moved(plan.wider),
      ...(used.length > 0 && { columns: moved(columns) }),
      ...(door && { door: { ...door, x: left.indexOf(door.x) } }),
    },
    tiles: kept.map((at) => tiles[at]),
    ...(looks && { looks }),
  }
}

/** It in the numbers of its sheet; `colours` count as the plan does, and go on behind its tiles. */
export function buildingOfPull(
  { plan }: PulledPicture,
  name: string,
  id: string,
  ids: readonly number[],
  colours?: SheetBuildingColours,
): SheetBuilding {
  const { colours: _colours, wider, taller, ...rest } = plan
  const idsOf = (tiles: readonly number[]) => tiles.map((at) => ids[at])
  return {
    ...rest,
    id,
    name,
    tiles: plan.tiles.map((rows) => rows.map(idsOf)),
    ...(wider?.length && { wider }),
    ...(taller?.length && { taller }),
    ...(colours && { colours: [{ ...colours, tiles: colours.tiles.map(idsOf) }] }),
  }
}
