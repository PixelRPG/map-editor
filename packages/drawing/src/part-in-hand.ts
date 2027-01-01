import type { ChangedPixel } from './change.ts'
import type { Colour } from './colour.ts'
import type { Area, Place, Size } from './drawing.ts'
import { colourAt, type Picture } from './picture.ts'
import { areaBetween } from './shapes.ts'
import type { DrawingSteps } from './strokes.ts'

interface Move {
  readonly rows: number
  readonly columns: number
}

/** A pixel of a part, counted from its upper left corner. */
type PartPixel = readonly [column: number, row: number, colour: Colour]

interface Part {
  /** Where it was cut out, or where the original of a copy is. */
  readonly area: Area
  /** How far it is from there now. */
  readonly by: Move
  /** The pixels of a copy. What was cut out is read again each time, a friend may have drawn on it. */
  readonly copied: readonly PartPixel[] | null
  /** Left is right. */
  readonly isMirrored: boolean
}

const NOWHERE: Move = { rows: 0, columns: 0 }

/**
 * A part of a picture somebody chose with a frame and moves about. It lies over the
 * picture until it is put down: what is below it is still there, and all the moves
 * until then are one step.
 */
export class PartInHand {
  private part: Part | null = null
  /** As it was when the hand came down. */
  private before: Part | null = null
  private from: Place | null = null
  private isMoving = false

  /** `steps` are those of the picture on the page. */
  constructor(private readonly steps: () => DrawingSteps) {}

  /** The frame as one sees it; it may reach over the edge of the picture. */
  get frame(): Area | null {
    return this.part && movedArea(this.part.area, this.part.by)
  }

  /** The hand comes down: in the frame it takes the part, anywhere else it begins another frame. */
  begin(place: Place): void {
    this.before = this.part
    this.from = place
    this.isMoving = !!this.frame && isWithin(this.frame, place)
  }

  /** Answers whether the part before was put down and changed the picture. */
  move(to: Place): boolean {
    if (!this.from) return false
    if (this.isMoving && this.before) {
      const { by } = this.before
      const [rows, columns] = [by.rows + to.row - this.from.row, by.columns + to.column - this.from.column]
      this.show({ ...this.before, by: { rows, columns } })
      return false
    }
    const isStep = this.putDown()
    const area = clipped(areaBetween(this.from, to), this.steps().picture)
    this.part = area && { area, by: NOWHERE, copied: null, isMirrored: false }
    return isStep
  }

  /** The hand goes up. A tap beside the frame puts the part down; answers whether that was a step. */
  end(): boolean {
    const isTapBeside = !!this.from && !this.isMoving && this.part === this.before
    this.from = null
    return isTapBeside && this.putDown()
  }

  /** As if the hand had never come down. */
  drop(): void {
    if (!this.from) return
    this.from = null
    if (this.isMoving && this.before) this.show(this.before)
    else this.part = this.before
  }

  /** The picture it was cut out of is gone, and the part with it. */
  letGo(): void {
    this.part = this.before = this.from = null
  }

  push(rows: number, columns: number): void {
    if (!this.part) return
    const { by } = this.part
    this.show({ ...this.part, by: { rows: by.rows + rows, columns: by.columns + columns } })
  }

  mirror(): void {
    if (this.part) this.show({ ...this.part, isMirrored: !this.part.isMirrored })
  }

  /**
   * The part is put down where it is, and a copy of it is in the hand: `tile` beside it, or as far as fits.
   * Answers whether putting it down was a step.
   */
  copy(tile: Size): boolean {
    const { part, frame } = this
    if (!part || !frame) return false
    const steps = this.steps()
    steps.drop()
    const copied = this.pixelsOf(part)
    this.show(part)
    const isStep = this.putDown()
    this.show({ area: frame, by: besideOriginal(frame, tile, steps.picture), copied, isMirrored: false })
    return isStep
  }

  /** The part stays where it is. Answers whether that was a step. */
  putDown(): boolean {
    this.part = null
    return this.steps().end()
  }

  /** Nothing is left of the part, neither here nor where it came from. Of a copy the original stays. */
  clear(): boolean {
    if (!this.part) return false
    const { area, copied } = this.part
    this.steps().drop()
    if (!copied) this.steps().lay(nothingIn(area))
    return this.putDown()
  }

  private show(wish: Part): void {
    const steps = this.steps()
    // From the picture as it is without the part.
    steps.drop()
    const part = { ...wish, by: heldNear(wish.area, wish.by, steps.picture) }
    const { row, column } = movedArea(part.area, part.by)
    const pixels = this.pixelsOf(part)
    this.part = part
    steps.lay([
      ...(part.copied ? [] : nothingIn(part.area)),
      ...pixels.map(([x, y, colour]): ChangedPixel => [column + x, row + y, colour]),
    ])
  }

  /** As they are seen now; the part itself must not lie on the picture. */
  private pixelsOf({ area, copied, isMirrored }: Part): readonly PartPixel[] {
    const pixels = copied ?? pixelsIn(this.steps().picture, area)
    return isMirrored ? mirrored(pixels, area.width) : pixels
  }
}

function nothingIn(area: Area): ChangedPixel[] {
  return cellsIn(area).map(([x, y]) => [x, y, null])
}

/** Where nothing is drawn in the part one sees what lies below. */
function pixelsIn(picture: Picture, area: Area): PartPixel[] {
  return cellsIn(area).flatMap(([x, y]): PartPixel[] => {
    const colour = colourAt(picture, x, y)
    return colour ? [[x - area.column, y - area.row, colour]] : []
  })
}

function mirrored(pixels: readonly PartPixel[], width: number): PartPixel[] {
  return pixels.map(([column, row, colour]) => [width - 1 - column, row, colour])
}

/** As far as `tile` to a side where the copy still fits, on the right first; else as far as there is room. */
function besideOriginal({ row, column, width, height }: Area, tile: Size, picture: Picture): Move {
  const room = (wish: number, space: number) => Math.max(0, Math.min(wish, space))
  const right = room(tile.width, picture.width - column - width)
  const left = room(tile.width, column)
  const down = room(tile.height, picture.height - row - height)
  const up = room(tile.height, row)
  const farthest = Math.max(right, left, down, up)
  if (right === farthest) return { rows: 0, columns: right }
  if (left === farthest) return { rows: 0, columns: -left }
  return { rows: down === farthest ? down : -up, columns: 0 }
}

function cellsIn({ row, column, width, height }: Area): Array<readonly [number, number]> {
  return Array.from(
    { length: width * height },
    (_, at) => [column + (at % width), row + Math.floor(at / width)] as const,
  )
}

function movedArea(area: Area, { rows, columns }: Move): Area {
  return { ...area, row: area.row + rows, column: area.column + columns }
}

export function isWithin({ row, column, width, height }: Area, at: Place): boolean {
  return at.row >= row && at.column >= column && at.row < row + height && at.column < column + width
}

/** What of it lies in the picture; `null` if nothing does. */
export function clipped({ row, column, width, height }: Area, picture: Picture): Area | null {
  const [top, left] = [Math.max(0, row), Math.max(0, column)]
  const [bottom, right] = [Math.min(picture.height, row + height), Math.min(picture.width, column + width)]
  return bottom > top && right > left ? { row: top, column: left, width: right - left, height: bottom - top } : null
}

/** One row and one column of the part stay in the picture, or nobody could take it again. */
function heldNear({ row, column, width, height }: Area, { rows, columns }: Move, picture: Picture): Move {
  const within = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))
  return {
    rows: within(rows, 1 - row - height, picture.height - 1 - row),
    columns: within(columns, 1 - column - width, picture.width - 1 - column),
  }
}
