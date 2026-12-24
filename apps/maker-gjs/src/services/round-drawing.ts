/** What drawing a round needs from the map editor. */
export interface RoundDrawingContext {
  /** Whether `placementId` is on the open map and walks a round. */
  canDraw(placementId: string): boolean
  /** Give the taps on the map to this one's round, or (`null`) back to the tool. */
  arm(placementId: string | null): void
  /** Strip the chrome down to the bar that says what a tap does, or put it back. */
  setDrawing(drawing: boolean): void
  /** Show this one clear of the bar; returns what moves the map back, or `null` when it did not move. */
  uncover(placementId: string): (() => void) | null
  /** How many of its stops it does not get to. */
  missedStops(placementId: string): number
  showMissed(count: number): void
  /** Say the round on the Selected page again. */
  refresh(placementId: string): void
}

/**
 * Draws the round of one person or enemy, tap by tap, until it is done.
 *
 * There is nothing to take back at the end: each tap is an edit with its own
 * undo step. So it ends without a question, by Done or Escape, and by itself
 * once the taps could no longer mean this one: it is gone, it walks no round
 * any more, something else is selected, another map is open or a run starts.
 */
export class RoundDrawing {
  private _placementId: string | null = null
  private _moveBack: (() => void) | null = null

  constructor(private readonly ctx: RoundDrawingContext) {}

  get isDrawing(): boolean {
    return this._placementId !== null
  }

  start(placementId: string): void {
    if (this._placementId === placementId || !this.ctx.canDraw(placementId)) return
    this._placementId = placementId
    this.ctx.arm(placementId)
    this.ctx.setDrawing(true)
    this.ctx.showMissed(this.ctx.missedStops(placementId))
    // Once, here: the map stays put while somebody is drawing on it.
    this._moveBack = this.ctx.uncover(placementId)
  }

  finish(): void {
    if (!this.isDrawing) return
    this._placementId = null
    this.ctx.arm(null)
    this.ctx.setDrawing(false)
    this._moveBack?.()
    this._moveBack = null
  }

  /** A tap set a stop or took one away. */
  stopTapped(placementId: string): void {
    if (placementId === this._placementId) this.ctx.refresh(placementId)
  }

  /** The Selected page shows `placementId` now, maybe the same one again. */
  selectionShown(placementId: string | null): void {
    if (this._placementId !== placementId) this.finish()
    else this.thingsChanged()
  }

  /** Something on the map changed, here or at a friend's. */
  thingsChanged(): void {
    const id = this._placementId
    if (id === null) return
    if (this.ctx.canDraw(id)) this.ctx.showMissed(this.ctx.missedStops(id))
    else this.finish()
  }
}
