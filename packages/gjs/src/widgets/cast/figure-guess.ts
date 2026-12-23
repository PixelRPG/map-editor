// How is this picture cut into the pictures of a walking figure? Figures
// have air around them, so the grid lines are the places where the drawing
// does NOT run on. That is no sign of its own (any gap looks like it), so
// only a short list of common layouts is tried. GTK-free, unit-tested.

import type { CharacterAnimationRole } from '@pixelrpg/engine'

import type { DirectionRole } from './character-animation.ts'
import { type AxisProfile, backgroundOf, pixelAt, readSheetProfile, type SheetPicture } from './sheet-profile.ts'
import type { SheetSlicing } from './sprite-set-import.model.ts'

export enum FigureLayout {
  /** Four rows, one per direction; three pictures, standing in the middle. */
  FourRowsOfThree = 'four-rows-of-three',
  /** Four rows, one per direction; four pictures, standing first. */
  FourRowsOfFour = 'four-rows-of-four',
  /** One row of twenty: per direction one standing and four walking pictures. */
  RowOfTwenty = 'row-of-twenty',
  /** One row of four walking pictures, the same ones for every direction. */
  RowOfFour = 'row-of-four',
  /** The whole picture is one standing figure. */
  Single = 'single',
}

/** Cells (`row * columns + column`) to play for each standing and walking role. */
export type FigureRoles = Readonly<Record<CharacterAnimationRole, readonly number[]>>

export interface FigureGuess {
  readonly layout: FigureLayout
  readonly slicing: Required<SheetSlicing>
  readonly columns: number
  readonly rows: number
  /** Which direction comes first, second, ... Pixels cannot tell this: it is the usual order, even in a sure guess. */
  readonly order: readonly DirectionRole[]
  readonly roles: FigureRoles
  /** The picture itself shows this grid. `false` means "ask the person". */
  readonly sure: boolean
}

interface LayoutRule {
  readonly layout: FigureLayout
  readonly columns: number
  readonly rows: number
  readonly order: readonly DirectionRole[]
  /** Cells from one direction to the next. */
  readonly step: number
  readonly idle: readonly number[]
  readonly walk: readonly number[]
}

/** Orders of the directions seen in sheets, most common first. */
export const FIGURE_ORDERS: ReadonlyArray<readonly DirectionRole[]> = [
  ['down', 'left', 'right', 'up'],
  ['up', 'left', 'down', 'right'],
  ['down', 'up', 'left', 'right'],
  ['up', 'down', 'left', 'right'],
  ['down', 'right', 'up', 'left'],
  ['up', 'right', 'down', 'left'],
]
const [ROWS_ORDER] = FIGURE_ORDERS
/** The order of our own sheets. */
const OWN_ORDER = FIGURE_ORDERS[3]

const RULES: readonly LayoutRule[] = [
  {
    layout: FigureLayout.FourRowsOfThree,
    columns: 3,
    rows: 4,
    order: ROWS_ORDER,
    step: 3,
    idle: [1],
    walk: [0, 1, 2, 1],
  },
  {
    layout: FigureLayout.FourRowsOfFour,
    columns: 4,
    rows: 4,
    order: ROWS_ORDER,
    step: 4,
    idle: [0],
    walk: [0, 1, 2, 3],
  },
  {
    layout: FigureLayout.RowOfTwenty,
    columns: 20,
    rows: 1,
    order: OWN_ORDER,
    step: 5,
    idle: [0],
    walk: [1, 2, 3, 4],
  },
  {
    layout: FigureLayout.RowOfFour,
    columns: 4,
    rows: 1,
    order: ROWS_ORDER,
    step: 0,
    idle: [0],
    walk: [0, 1, 2, 3],
  },
]
const SINGLE: LayoutRule = {
  layout: FigureLayout.Single,
  columns: 1,
  rows: 1,
  order: ROWS_ORDER,
  step: 0,
  idle: [0],
  walk: [0],
}

/** A figure is at least this wide, and between as tall as wide and twice that. */
const MIN_CELL = 8
const MAX_TALLNESS = 2
/** On the grid lines the drawing may run on at most this often, 1 = as anywhere else. */
const CLEAN_CUT = 0.5

/** The cells of `layout` when its directions come in `order`. */
export function figureRoles(layout: FigureLayout, order: readonly DirectionRole[]): FigureRoles {
  const rule = RULES.find((known) => known.layout === layout) ?? SINGLE
  const cells = (direction: DirectionRole, steps: readonly number[]) =>
    steps.map((cell) => cell + Math.max(0, order.indexOf(direction)) * rule.step)
  return {
    'idle-up': cells('up', rule.idle),
    'idle-down': cells('down', rule.idle),
    'idle-left': cells('left', rule.idle),
    'idle-right': cells('right', rule.idle),
    'walk-up': cells('up', rule.walk),
    'walk-down': cells('down', rule.walk),
    'walk-left': cells('left', rule.walk),
    'walk-right': cells('right', rule.walk),
  }
}

/**
 * The layout a `columns` × `rows` grid stands for, with its usual order of
 * directions; `null` when no known figure is cut like that. For a grid set
 * by hand, which no guess names.
 */
export function figureLayoutFor(
  columns: number,
  rows: number,
): { layout: FigureLayout; order: readonly DirectionRole[] } | null {
  const rule = [...RULES, SINGLE].find((known) => known.columns === columns && known.rows === rows)
  return rule ? { layout: rule.layout, order: rule.order } : null
}

/** How often the drawing runs on across the lines at `start`, `start + size`, ..., against the average line. */
function cutThrough(axis: AxisProfile, size: number, start: number): number {
  let sum = 0
  let lines = 0
  for (let i = start; i < axis.scanned; i += size) {
    sum += axis.joined[i]
    lines++
  }
  const average = axis.joined.reduce((total, share) => total + share, 0) / Math.max(1, axis.scanned - 1)
  return lines > 0 && average > 0 ? sum / lines / average : 0
}

function hasDrawing(picture: SheetPicture, left: number, top: number, width: number, height: number): boolean {
  const background = backgroundOf(picture)
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) {
      const pixel = pixelAt(picture, x, y)
      if (pixel !== 0 && pixel !== background) return true
    }
  }
  return false
}

/** Every cell holds something: a gap means that the sheet is laid out in another way. */
function isFilled(picture: SheetPicture, { columns, rows }: LayoutRule, width: number, height: number): boolean {
  for (let cell = 0; cell < columns * rows; cell++) {
    if (!hasDrawing(picture, (cell % columns) * width, Math.floor(cell / columns) * height, width, height)) return false
  }
  return true
}

function toGuess(picture: SheetPicture, rule: LayoutRule, sure: boolean): FigureGuess {
  const { layout, columns, rows, order } = rule
  const slicing = {
    spriteWidth: Math.max(1, picture.width / columns),
    spriteHeight: Math.max(1, picture.height / rows),
    spacing: 0,
    margin: 0,
  }
  return { layout, slicing, columns, rows, order, roles: figureRoles(layout, order), sure }
}

function isPlausible({ width, height }: SheetPicture, { columns, rows }: LayoutRule): boolean {
  if (width % columns !== 0 || height % rows !== 0) return false
  const [cellWidth, cellHeight] = [width / columns, height / rows]
  return cellWidth >= MIN_CELL && cellHeight >= cellWidth && cellHeight <= cellWidth * MAX_TALLNESS
}

/**
 * Guess how `picture` holds a walking figure, best guess first. Never
 * empty; the last resort is the whole picture as one standing figure.
 */
export function guessFigure(picture: SheetPicture): FigureGuess[] {
  const single = toGuess(picture, SINGLE, false)
  const plausible = RULES.filter((rule) => isPlausible(picture, rule))
  if (plausible.length === 0) return [single]

  const { across, down } = readSheetProfile(picture)
  const rated = plausible.map((rule) => {
    const width = picture.width / rule.columns
    const height = picture.height / rule.rows
    const cut = Math.max(cutThrough(across, width, width), rule.rows > 1 ? cutThrough(down, height, height) : 0)
    // A gap through the middle of every cell means two figures in one cell.
    const whole =
      cutThrough(across, width, Math.floor(width / 2)) > CLEAN_CUT &&
      cutThrough(down, height, Math.floor(height / 2)) > CLEAN_CUT
    return { rule, cut, clean: whole && cut <= CLEAN_CUT && isFilled(picture, rule, width, height) }
  })
  const onlyOneClean = rated.filter(({ clean }) => clean).length === 1
  return [
    ...rated
      .sort((a, b) => Number(b.clean) - Number(a.clean) || a.cut - b.cut)
      // Four pictures in a row can be steps or directions, so that is never sure.
      .map(({ rule, clean }) =>
        toGuess(picture, rule, clean && onlyOneClean && rule.layout !== FigureLayout.RowOfFour),
      ),
    single,
  ]
}
