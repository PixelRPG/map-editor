import { changeBetween, type ChangedPixel, type PixelChange, withChange } from './change.ts'
import type { Colour } from './colour.ts'
import type { Place } from './drawing.ts'
import { isClear, type Picture } from './picture.ts'
import { cellsInside, type DrawingSteps } from './strokes.ts'

/** A picture that is in the game already, as whoever looks after it gives it. */
export interface PictureInGame {
  /** As it is now; `null` when it is gone. */
  read(): Picture | null
  /** One stroke. Answers whether it is in the game. */
  change(change: PixelChange): boolean
  /** Take back the last stroke of this person, whatever others drew since. Answers whether there was one. */
  undo(): boolean
  redo(): boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
}

/**
 * Drawing on a picture that is in the game: each stroke goes there when it is
 * done, and the steps to take back are the game's, so they are there again the
 * next time. Others may draw on it as well, see {@link readAgain}.
 */
export class StrokesInGame implements DrawingSteps {
  private there: Picture
  private now: Picture
  /** The stroke in progress, by the number of the pixel. */
  private drawn = new Map<number, ChangedPixel>()

  /** `there` is the picture as it is now. */
  constructor(
    private readonly game: PictureInGame,
    there: Picture,
  ) {
    this.there = there
    this.now = there
  }

  get picture(): Picture {
    return this.now
  }

  /** The pixels of the stroke in progress by their number, empty without one. Each stroke has a map of its own. */
  get inHand(): ReadonlyMap<number, ChangedPixel> {
    return this.drawn
  }

  get canUndo(): boolean {
    return this.game.canUndo
  }

  get canRedo(): boolean {
    return this.game.canRedo
  }

  get isClear(): boolean {
    return isClear(this.now)
  }

  paint(places: readonly Place[], colour: Colour | null): void {
    this.lay(places.map(({ row, column }) => [column, row, colour]))
  }

  lay(laid: readonly ChangedPixel[]): void {
    const cells = cellsInside(this.now, laid)
    for (const cell of cells) this.drawn.set(cell[1] * this.now.width + cell[0], cell)
    this.now = withChange(this.now, { cells })
  }

  end(): boolean {
    const change = changeBetween(this.there, this.now)
    // Before the game says that it changed, or the stroke would be laid over itself.
    this.drawn = new Map()
    const isDone = change.cells.length > 0 && this.game.change(change)
    this.readAgain()
    return isDone
  }

  drop(): void {
    this.drawn = new Map()
    this.now = this.there
  }

  put(picture: Picture): boolean {
    this.end()
    this.now = picture
    return this.end()
  }

  undo(): boolean {
    this.end()
    return this.after(this.game.undo())
  }

  redo(): boolean {
    this.end()
    return this.after(this.game.redo())
  }

  /** Somebody else drew on it. A stroke in progress stays on top. */
  readAgain(): void {
    const there = this.game.read()
    if (!there) return
    const isOtherSize = there.width !== this.now.width || there.height !== this.now.height
    if (isOtherSize) this.drawn = new Map()
    this.there = there
    this.now = this.drawn.size > 0 ? withChange(there, { cells: [...this.drawn.values()] }) : there
  }

  private after(isDone: boolean): boolean {
    this.readAgain()
    return isDone
  }
}
