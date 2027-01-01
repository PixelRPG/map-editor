/**
 * The buildings a sheet has (`SpriteSetData.buildings`): what one may look like
 * in a file, and what can be built of it with the tiles the sheet still has.
 */

import type { SheetPiece, SpriteSetData } from '../types/data/SpriteSetData.ts'
import { type BuildingColours, type BuildingPlan, buildingStamp, NO_TILE, smallestSize } from './building.ts'
import { pieceOfSprite, spriteOfPiece } from './sheet-piece.ts'

/** A part that can have another colour, and what it and each colour are called. */
export interface SheetBuildingColours extends BuildingColours {
  readonly name: string
  readonly names: readonly string[]
}

/** A building as its sheet tells it. Names are in the words of whoever made the sheet. */
export interface SheetBuilding extends Omit<BuildingPlan, 'colours'> {
  readonly name: string
  /** What somebody may type to find it, besides its name. */
  readonly words?: string
  readonly colours?: readonly SheetBuildingColours[]
}

/** A building of one game, and how its parts can look; the colours are in the order of the plan. */
export interface PlannedBuilding {
  readonly plan: BuildingPlan
  /** A part is shown by one of its tiles. */
  readonly parts: readonly {
    readonly id: string
    readonly name: string
    readonly colours: readonly { readonly name: string; readonly tile: number }[]
  }[]
}

/** What a sheet calls a building and this build cannot read as one: its place in the list, and its name or `''`. */
export interface UnreadBuilding {
  readonly index: number
  readonly name: string
}

/** Larger than any drawing of a building; what somebody pulls can be larger. */
const MAX_SIDE = 64
const MAX_LAYERS = 8

type Check = (value: unknown) => boolean

const isText: Check = (value) => typeof value === 'string' && value !== ''
const isCount =
  (least: number, end = Number.MAX_SAFE_INTEGER): Check =>
  (value) =>
    Number.isInteger(value) && Number(value) >= least && Number(value) < end
const isListOf =
  (check: Check, least = 1, most = Number.MAX_SAFE_INTEGER): Check =>
  (value) =>
    Array.isArray(value) && value.length >= least && value.length <= most && value.every(check)
const isMaybe =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value)
const isTile = isCount(0)
/** Different ones of `count` columns or rows, in their order. */
const isPick =
  (count: number, least = 1): Check =>
  (value) =>
    isListOf(isCount(0, count), least)(value) &&
    (value as readonly number[]).every((one, i, all) => i === 0 || one > all[i - 1])

/** How many columns and rows a drawing has, `null` where it is none or its rows are not equally long. */
function sideOf(drawing: unknown): readonly [columns: number, rows: number] | null {
  if (!isListOf(isListOf(isCount(NO_TILE), 1, MAX_SIDE), 1, MAX_SIDE)(drawing)) return null
  const rows = drawing as readonly (readonly number[])[]
  return rows.every(({ length }) => length === rows[0].length) ? [rows[0].length, rows.length] : null
}

function areColours(value: unknown): boolean {
  const { id, name, names, tiles } = (value ?? {}) as Partial<SheetBuildingColours>
  return (
    isText(id) &&
    isText(name) &&
    isListOf(isListOf(isTile))(tiles) &&
    isListOf(isText, tiles?.length, tiles?.length)(names) &&
    tiles!.every(({ length }) => length === tiles![0].length)
  )
}

/** Whether `value` is a building one can make. It may come out of any file, or from a friend. */
export function isSheetBuilding(value: unknown): value is SheetBuilding {
  const { id, name, words, tiles, inside, above, columns, rows, wider, taller, door, windows, mixed, colours } =
    (value ?? {}) as Partial<SheetBuilding>
  if (!isText(id) || !isText(name) || !isMaybe((one) => typeof one === 'string')(words)) return false
  const sides = isListOf((one) => sideOf(one) !== null, 1, MAX_LAYERS)(tiles) ? tiles!.map(sideOf) : []
  const [side] = sides
  if (!side || sides.some((other) => other?.join() !== side.join())) return false
  const [across, down] = side
  // The door is in the smallest one, too.
  const isOf = (shown: readonly number[] | undefined, count: number) => (at: unknown) =>
    isCount(0, count)(at) && (shown?.includes(at as number) ?? true)
  return (
    [undefined, 'door', 'gap'].includes(inside) &&
    isMaybe(isCount(0, down))(above) &&
    isMaybe(isPick(across))(columns) &&
    isMaybe(isPick(down))(rows) &&
    isMaybe(isPick(across, 0))(wider) &&
    isMaybe(isListOf(isCount(0, down), 0))(taller) &&
    (door === undefined ? !inside : isOf(columns, across)(door?.x) && isOf(rows, down)(door?.y)) &&
    (windows === undefined ||
      (isListOf(isTile)(windows?.tiles) &&
        isListOf(isCount(0, down))(windows.rows) &&
        isMaybe(isListOf(isCount(0, across)))(windows.among))) &&
    isMaybe(isListOf(isTile))(mixed) &&
    isMaybe(isListOf(areColours, 0))(colours)
  )
}

/** The entries of its `buildings` that are none. They stay in the file as they are, and nobody is offered them. */
export function unreadBuildingsOf(sheet: SpriteSetData | null | undefined): readonly UnreadBuilding[] {
  const buildings: unknown = sheet?.buildings
  if (buildings === undefined) return []
  return (Array.isArray(buildings) ? buildings : [buildings]).flatMap((one: unknown, index) => {
    const name = (one as Partial<SheetBuilding> | null)?.name
    return isSheetBuilding(one) ? [] : [{ index, name: typeof name === 'string' ? name : '' }]
  })
}

/** The buildings of `sheet` one can make. */
export function buildingsIn({ buildings }: Pick<SpriteSetData, 'buildings'>): readonly SheetBuilding[] {
  return Array.isArray(buildings) ? buildings.filter(isSheetBuilding) : []
}

/** `building` with the tiles `sheet` has; `null` where one it needs was taken out. A colour that lacks one is left out. */
export function planOf(
  { name: _name, words: _words, colours = [], ...plan }: SheetBuilding,
  { sprites }: Pick<SpriteSetData, 'sprites'>,
): PlannedBuilding | null {
  const there = new Set(sprites.map(({ id }) => id))
  const areThere = (tiles: readonly number[]) => tiles.every((tile) => tile === NO_TILE || there.has(tile))
  const needed = [...plan.tiles.flat(2), ...(plan.windows?.tiles ?? []), ...(plan.mixed ?? [])]
  if (!areThere(needed)) return null
  // The first colour is the one of the drawing, by which the others are found.
  const parts = colours.flatMap(({ id, name, names, tiles }) => {
    const whole = tiles.flatMap((own, i) => (areThere(own) ? [{ name: names[i], tiles: own }] : []))
    return whole[0]?.tiles === tiles[0] ? [{ id, name, colours: whole }] : []
  })
  return {
    plan: { ...plan, colours: parts.map(({ id, colours }) => ({ id, tiles: colours.map(({ tiles }) => tiles) })) },
    parts: parts.map(({ colours, ...part }) => ({
      ...part,
      colours: colours.map(({ name, tiles: [tile] }) => ({ name, tile })),
    })),
  }
}

/** A building of a game by its name. */
export interface NamedBuilding extends PlannedBuilding {
  readonly name: string
}

const planned = new WeakMap<SpriteSetData, readonly NamedBuilding[]>()

/** The buildings of `sheet` one can make with the tiles it has, by their names. */
export function namedBuildingsOf(sheet: SpriteSetData): readonly NamedBuilding[] {
  let found = planned.get(sheet)
  if (!found) {
    found = buildingsIn(sheet).flatMap((building) => {
      const one = planOf(building, sheet)
      return one ? [{ ...one, name: building.name }] : []
    })
    planned.set(sheet, found)
  }
  return found
}

/** "House, light blue roof, grey wall": its name with the colours that are not the first. */
export function nameInColours({ name, parts }: NamedBuilding, colours: readonly number[]): string {
  const said = parts.flatMap((part, i) => {
    const colour = part.colours[colours[i] ?? 0]
    return colours[i] && colour ? [`${colour.name} ${part.name}`.toLowerCase()] : []
  })
  return [name, ...said].join(', ')
}

const pictures = new WeakMap<SheetOfBuildings, ReadonlySet<SheetPiece>>()

type SheetOfBuildings = Pick<SpriteSetData, 'buildings' | 'columns' | 'pieces'>

/** The pictures of `sheet` that are a building in its smallest size. */
export function picturesOfBuildings(sheet: SheetOfBuildings): ReadonlySet<SheetPiece> {
  let found = pictures.get(sheet)
  if (!found) {
    found = new Set(buildingsIn(sheet).flatMap((building) => pictureOfBuilding(sheet, building) ?? []))
    pictures.set(sheet, found)
  }
  return found
}

const others = new WeakMap<SheetOfBuildings, ReadonlyMap<number, number | null>>()

/**
 * The tiles of `sheet` a building has beside those of its picture: in another colour, with the tile of the
 * picture each is in the place of, and windows, which lie on one of them, with `null`.
 */
export function tilesBesidePictures(sheet: SheetOfBuildings): ReadonlyMap<number, number | null> {
  let found = others.get(sheet)
  if (!found) {
    const pairs = buildingsIn(sheet).flatMap((building) => {
      if (!pictureOfBuilding(sheet, building)) return []
      const { colours = [], windows } = building
      const inColour = colours.flatMap(({ tiles: [drawn, ...looks] }) =>
        looks.flatMap((tiles) => tiles.map((tile, i) => [tile, drawn[i]] as const)),
      )
      return [...(windows?.tiles ?? []).map((tile) => [tile, null] as const), ...inColour]
    })
    found = new Map(pairs.filter(([tile]) => !pieceOfSprite(sheet, tile)))
    others.set(sheet, found)
  }
  return found
}

/** The picture of several tiles on `sheet` that is `plan` in its smallest size, windows aside: both are one thing. */
export function pictureOfBuilding(
  sheet: Pick<SpriteSetData, 'columns' | 'pieces'>,
  plan: BuildingPlan,
): SheetPiece | null {
  const { columns, rows } = smallestSize(plan)
  const alike = (sheet.pieces ?? []).filter((piece) => piece.columns === columns && piece.rows === rows)
  if (alike.length === 0) return null
  const layers = buildingStamp({ plan: { ...plan, windows: undefined }, spriteSetId: '' }).piece.layers
  const shown = Array.from({ length: columns * rows }, (_, i) =>
    layers.flatMap(({ cells }) => cells[i].map(({ spriteId }) => spriteId)).join(),
  )
  const isIt = (piece: SheetPiece) =>
    shown.every((tiles, i) => tiles === `${spriteOfPiece(sheet, piece, i % columns, Math.floor(i / columns))}`)
  return alike.find(isIt) ?? null
}
