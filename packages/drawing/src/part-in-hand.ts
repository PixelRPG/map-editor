import type { ChangedPixel } from './change.ts'
import type { Area, Place } from './drawing.ts'
import { colourAt, type Picture } from './picture.ts'
import { areaBetween } from './shapes.ts'
import type { DrawingSteps } from './strokes.ts'

interface Move {
  readonly rows: number
  readonly columns: number
}

interface Part {
  /** Where it was cut out. */
  readonly area: Area
  /** How far it is from there now. */
  readonly by: Move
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
      const { area, by } = this.before
      const [rows, columns] = [by.rows + to.row - this.from.row, by.columns + to.column - this.from.column]
      this.show(area, { rows, columns })
      return false
    }
    const isStep = this.putDown()
    const area = clipped(areaBetween(this.from, to), this.steps().picture)
    this.part = area && { area, by: NOWHERE }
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
    if (this.isMoving && this.before) this.show(this.before.area, this.before.by)
    else this.part = this.before
  }

  push(rows: number, columns: number): void {
    if (!this.part) return
    const { area, by } = this.part
    this.show(area, { rows: by.rows + rows, columns: by.columns + columns })
  }

  /** The part stays where it is. Answers whether that was a step. */
  putDown(): boolean {
    this.part = null
    return this.steps().end()
  }

  /** Nothing is left of the part, neither here nor where it came from. */
  clear(): boolean {
    if (!this.part) return false
    const { area } = this.part
    this.steps().drop()
    this.steps().lay(cellsIn(area).map(([column, row]) => [column, row, null]))
    return this.putDown()
  }

  private show(area: Area, wish: Move): void {
    const steps = this.steps()
    // From the picture as it is without the part, a friend may have drawn on it.
    steps.drop()
    const by = heldNear(area, wish, steps.picture)
    this.part = { area, by }
    if (by.rows !== 0 || by.columns !== 0) steps.lay(movedCells(steps.picture, area, by))
  }
}

/** The place it came from is clear; where nothing is drawn in the part one sees what lies below. */
export function movedCells(picture: Picture, area: Area, by: Move): ChangedPixel[] {
  const cells = cellsIn(area)
  return [
    ...cells.map(([column, row]): ChangedPixel => [column, row, null]),
    ...cells.flatMap(([column, row]): ChangedPixel[] => {
      const colour = colourAt(picture, column, row)
      return colour ? [[column + by.columns, row + by.rows, colour]] : []
    }),
  ]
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
function clipped({ row, column, width, height }: Area, picture: Picture): Area | null {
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
