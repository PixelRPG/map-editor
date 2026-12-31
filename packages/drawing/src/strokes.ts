import { changeBetween, type ChangedPixel, type PixelChange, withChange } from './change.ts'
import type { Colour } from './colour.ts'
import type { Place } from './drawing.ts'
import { isClear, type Picture } from './picture.ts'

/** Drawing in steps, wherever the picture is kept. What the drawing page works on. */
export interface DrawingSteps {
  readonly picture: Picture
  readonly canUndo: boolean
  readonly canRedo: boolean
  /** Whether nothing is drawn at all. */
  readonly isClear: boolean
  /** Give `places` this colour, `null` clears them. Part of a stroke until {@link end}; what lies outside is passed over. */
  paint(places: readonly Place[], colour: Colour | null): void
  /** The same for pixels of many colours. */
  lay(cells: readonly ChangedPixel[]): void
  /** The stroke is done. Answers whether it changed anything: one that did not is no step. */
  end(): boolean
  /** As if the stroke in progress had never begun. */
  drop(): void
  /** Another picture of the same size, as one step. */
  put(picture: Picture): boolean
  undo(): boolean
  redo(): boolean
}

interface Step {
  readonly there: PixelChange
  readonly back: PixelChange
}

/** Those that are in the picture. */
export function cellsInside({ width, height }: Picture, cells: readonly ChangedPixel[]): ChangedPixel[] {
  return cells.filter(([x, y]) => x >= 0 && y >= 0 && x < width && y < height)
}

/** A picture somebody draws on. From touching it to letting go is one step, with a way back and there again. */
export class Strokes implements DrawingSteps {
  private done: Step[] = []
  private undone: Step[] = []
  /** The picture before the stroke in progress. */
  private before: Picture | null = null

  constructor(private now: Picture) {}

  get picture(): Picture {
    return this.now
  }

  get canUndo(): boolean {
    return this.done.length > 0
  }

  get canRedo(): boolean {
    return this.undone.length > 0
  }

  get isClear(): boolean {
    return isClear(this.now)
  }

  paint(places: readonly Place[], colour: Colour | null): void {
    this.lay(places.map(({ row, column }) => [column, row, colour]))
  }

  lay(cells: readonly ChangedPixel[]): void {
    this.before ??= this.now
    this.now = withChange(this.now, { cells: cellsInside(this.now, cells) })
  }

  end(): boolean {
    const before = this.before
    this.before = null
    if (!before) return false
    const there = changeBetween(before, this.now)
    if (there.cells.length === 0) return false
    this.done.push({ there, back: changeBetween(this.now, before) })
    this.undone = []
    return true
  }

  drop(): void {
    this.now = this.before ?? this.now
    this.before = null
  }

  put(picture: Picture): boolean {
    this.end()
    this.before = this.now
    this.now = picture
    return this.end()
  }

  undo(): boolean {
    this.end()
    const step = this.done.pop()
    if (!step) return false
    this.undone.push(step)
    this.now = withChange(this.now, step.back)
    return true
  }

  redo(): boolean {
    this.end()
    const step = this.undone.pop()
    if (!step) return false
    this.done.push(step)
    this.now = withChange(this.now, step.there)
    return true
  }
}
