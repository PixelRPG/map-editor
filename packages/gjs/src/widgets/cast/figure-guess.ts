// How is this picture cut into the pictures of a walking figure? Figures
// have air around them, so the grid lines are the places where the drawing
// does NOT run on. That is no sign of its own (any gap looks like it), so
// only a short list of common layouts is tried. A sheet may also have gaps
// between the pictures and a border around them: see `gappedCuts`.
// GTK-free, unit-tested.

import type { CharacterAnimationRole } from '@pixelrpg/engine'

import type { DirectionRole } from './character-animation.ts'
import { readDrift, readGaps, widestBorder, widestGap } from './sheet-gaps.ts'
import {
  type AxisProfile,
  backgroundOf,
  pixelAt,
  readSheetProfile,
  type SheetPicture,
  type SheetProfile,
} from './sheet-profile.ts'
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
  /** A few pictures in one row, as a child draws them: standing first, and all of them for every direction. */
  FewInRow = 'few-in-row',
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
/** Sizes a figure is usually drawn in, for its width and its height. */
const USUAL_SIZES: ReadonlySet<number> = new Set([8, 16, 24, 32, 48, 64])
/** A cut the drawings wander off by this many px more than in another one is the wrong one. */
const DRIFT = 2
/** Air around the figures lets many cuts pass; the first few say it all. */
const MAX_GAPPED = 2

/** So many pictures in a row are the steps of one walk. */
const MOST_IN_ROW = 8

function fewInRow(columns: number): LayoutRule {
  const walk = Array.from({ length: columns }, (_, i) => i)
  return { layout: FigureLayout.FewInRow, columns, rows: 1, order: ROWS_ORDER, step: 0, idle: [0], walk }
}

/** The cells of `layout` when its directions come in `order`; {@link FigureLayout.FewInRow} has `columns` of them. */
export function figureRoles(layout: FigureLayout, order: readonly DirectionRole[], columns = 1): FigureRoles {
  const known = layout === FigureLayout.FewInRow ? fewInRow(columns) : RULES.find((rule) => rule.layout === layout)
  const rule = known ?? SINGLE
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
  const known = [...RULES, SINGLE].find((rule) => rule.columns === columns && rule.rows === rows)
  const rule = known ?? (rows === 1 && columns > 1 && columns <= MOST_IN_ROW ? fewInRow(columns) : null)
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

function tightCut(picture: SheetPicture, { columns, rows }: LayoutRule): Required<SheetSlicing> {
  return {
    spriteWidth: Math.max(1, picture.width / columns),
    spriteHeight: Math.max(1, picture.height / rows),
    spacing: 0,
    margin: 0,
  }
}

function toGuess(rule: LayoutRule, slicing: Required<SheetSlicing>, sure: boolean): FigureGuess {
  const { layout, columns, rows, order } = rule
  return { layout, slicing, columns, rows, order, roles: figureRoles(layout, order), sure }
}

function isFigureSize(width: number, height: number): boolean {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return false
  return width >= MIN_CELL && height >= width && height <= width * MAX_TALLNESS
}

function isPlausible({ width, height }: SheetPicture, { columns, rows }: LayoutRule): boolean {
  return isFigureSize(width / columns, height / rows)
}

const isUsual = ({ spriteWidth, spriteHeight }: SheetSlicing) =>
  USUAL_SIZES.has(spriteWidth) && USUAL_SIZES.has(spriteHeight)

// --- Gaps and a border -----------------------------------------------------

interface GappedCut {
  readonly rule: LayoutRule
  readonly slicing: Required<SheetSlicing>
  readonly usual: boolean
  /** The gaps show by themselves, see `readGaps`. */
  readonly edged: boolean
  readonly drift: number
}

/** Every cell holds more than one colour. */
function hasPictures(picture: SheetPicture, { columns, rows }: LayoutRule, slicing: Required<SheetSlicing>): boolean {
  const { spriteWidth, spriteHeight, spacing, margin } = slicing
  const isDrawn = (left: number, top: number) => {
    const ground = pixelAt(picture, left, top)
    for (let y = top; y < top + spriteHeight; y++) {
      for (let x = left; x < left + spriteWidth; x++) if (pixelAt(picture, x, y) !== ground) return true
    }
    return false
  }
  for (let cell = 0; cell < columns * rows; cell++) {
    const left = margin + (cell % columns) * (spriteWidth + spacing)
    if (!isDrawn(left, margin + Math.floor(cell / columns) * (spriteHeight + spacing))) return false
  }
  return true
}

/** A line of one colour through the middle of all cells: each holds two figures. */
function holdsTwo({ across, down }: SheetProfile, { columns, rows }: LayoutRule, slicing: Required<SheetSlicing>) {
  const { spriteWidth, spriteHeight, spacing, margin } = slicing
  const isSplit = (axis: AxisProfile, cells: number, size: number) => {
    for (let cell = 0; cell < cells; cell++) {
      if (axis.fill[margin + cell * (size + spacing) + Math.floor(size / 2)] === null) return false
    }
    return true
  }
  return isSplit(across, columns, spriteWidth) || isSplit(down, rows, spriteHeight)
}

/**
 * The cuts with gaps or a border that fit the picture to the last px and
 * run through nothing drawn, best one first. Air around the figures can pass
 * for a gap, so the usual sizes come first, and then the cut in which every
 * figure sits at the same place of its cell.
 */
function gappedCuts(picture: SheetPicture, profile: SheetProfile): GappedCut[] {
  const cuts: GappedCut[] = []
  for (const rule of RULES) {
    const { columns, rows } = rule
    const [mostWide, mostTall] = [picture.width / columns, picture.height / rows]
    for (let spacing = 0; spacing <= widestGap(mostWide); spacing++) {
      for (let margin = spacing === 0 ? 1 : 0; margin <= widestBorder(mostWide); margin++) {
        const spriteWidth = (picture.width - 2 * margin - (columns - 1) * spacing) / columns
        const spriteHeight = (picture.height - 2 * margin - (rows - 1) * spacing) / rows
        if (!isFigureSize(spriteWidth, spriteHeight) || mostTall < MIN_CELL) continue
        if (spacing > widestGap(spriteWidth) || margin > widestBorder(spriteWidth)) continue
        const slicing = { spriteWidth, spriteHeight, spacing, margin }
        const gaps = readGaps(profile, slicing)
        if (!gaps || gaps.bare > 0 || holdsTwo(profile, rule, slicing) || !hasPictures(picture, rule, slicing)) continue
        cuts.push({ rule, slicing, usual: isUsual(slicing), edged: gaps.edged, drift: gaps.drift })
      }
    }
  }
  /** Most sheets have no border, or one as wide as the gaps. */
  const oddBorder = ({ slicing }: GappedCut) => slicing.margin !== 0 && slicing.margin !== slicing.spacing
  return cuts.sort(
    (a, b) =>
      Number(b.usual) - Number(a.usual) ||
      Number(b.edged) - Number(a.edged) ||
      Math.round(a.drift) - Math.round(b.drift) ||
      Number(oddBorder(a)) - Number(oddBorder(b)) ||
      a.slicing.margin + a.slicing.spacing - b.slicing.margin - b.slicing.spacing,
  )
}

/** The best cut has the usual size, and no other one explains the picture as well. */
function isSureCut([best, ...others]: readonly GappedCut[]): boolean {
  if (!best) return false
  // Four pictures in a row can be steps or directions, so that is never sure.
  if (!best.usual || best.rule.layout === FigureLayout.RowOfFour) return false
  return others.every((other) => !other.usual || (best.edged && !other.edged) || other.drift >= best.drift + DRIFT)
}

/**
 * Guess how `picture` holds a walking figure, best guess first. Never
 * empty; the last resort is the whole picture as one standing figure.
 */
export function guessFigure(picture: SheetPicture): FigureGuess[] {
  const single = toGuess(SINGLE, tightCut(picture, SINGLE), false)
  const profile = readSheetProfile(picture)
  const gapped = gappedCuts(picture, profile)
  const tight = tightCuts(picture, profile)
  const clean = tight.filter((cut) => cut.clean)

  // A clean cut without gaps is another good answer, so ask.
  const sure = clean.length === 0 && isSureCut(gapped)
  const gappedGuesses = gapped.slice(0, sure ? 1 : MAX_GAPPED).map(({ rule, slicing }) => toGuess(rule, slicing, sure))
  // Cut without its gaps, a sheet can still divide evenly, but into an odd
  // size that slips a bit further off with every cell.
  const isSlipped = ({ slicing, drift }: TightCut) =>
    gapped.length > 0 && gapped[0].usual && !isUsual(slicing) && drift >= gapped[0].drift + DRIFT
  const slipped = clean.some(isSlipped)
  const tightGuesses = tight.map(({ rule, slicing, clean: isClean }) =>
    toGuess(rule, slicing, isClean && clean.length === 1 && !slipped && rule.layout !== FigureLayout.RowOfFour),
  )
  if (clean.length === 0 || slipped) return [...gappedGuesses, ...tightGuesses, single]
  return [...tightGuesses, single]
}

interface TightCut {
  readonly rule: LayoutRule
  readonly slicing: Required<SheetSlicing>
  /** How much the drawing runs on across the cuts, 1 = as anywhere else. */
  readonly cut: number
  readonly clean: boolean
  readonly drift: number
}

/** The layouts that divide the picture evenly without gaps, best one first. */
function tightCuts(picture: SheetPicture, profile: SheetProfile): TightCut[] {
  const { across, down } = profile
  return RULES.filter((rule) => isPlausible(picture, rule))
    .map((rule) => {
      const slicing = tightCut(picture, rule)
      const { spriteWidth: width, spriteHeight: height } = slicing
      const cut = Math.max(cutThrough(across, width, width), rule.rows > 1 ? cutThrough(down, height, height) : 0)
      // A gap through the middle of every cell means two figures in one cell.
      const whole =
        cutThrough(across, width, Math.floor(width / 2)) > CLEAN_CUT &&
        cutThrough(down, height, Math.floor(height / 2)) > CLEAN_CUT
      const clean = whole && cut <= CLEAN_CUT && isFilled(picture, rule, width, height)
      return { rule, slicing, cut, clean, drift: readDrift(profile, slicing) }
    })
    .sort((a, b) => Number(b.clean) - Number(a.clean) || a.cut - b.cut)
}
