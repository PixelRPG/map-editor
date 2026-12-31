import { changeBetween, type PixelChange, withChange } from './change.ts'
import type { Colour } from './colour.ts'
import type { Place } from './drawing.ts'
import { colourAt, type Picture } from './picture.ts'

interface Step {
  readonly there: PixelChange
  readonly back: PixelChange
}

/** A picture somebody draws on. From touching it to letting go is one step, with a way back and there again. */
export class Strokes {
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

  /** Whether nothing is drawn at all. */
  get isClear(): boolean {
    const { width, height } = this.now
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) if (colourAt(this.now, x, y) !== null) return false
    }
    return true
  }

  /** Give `places` this colour, `null` clears them. Part of a stroke until {@link end}; what lies outside is passed over. */
  paint(places: readonly Place[], colour: Colour | null): void {
    this.before ??= this.now
    const { width, height } = this.now
    const inside = places.filter(({ row, column }) => row >= 0 && column >= 0 && row < height && column < width)
    this.now = withChange(this.now, { cells: inside.map(({ row, column }) => [column, row, colour]) })
  }

  /** The stroke is done. Answers whether it changed anything: one that did not is no step. */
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

  /** As if the stroke in progress had never begun. */
  drop(): void {
    this.now = this.before ?? this.now
    this.before = null
  }

  /** Another picture of the same size, as one step. */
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
