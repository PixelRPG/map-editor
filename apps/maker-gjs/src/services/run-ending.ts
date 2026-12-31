import type { ViewName } from './view-mode-map.ts'

export interface RunEndingContext {
  view(): ViewName | null
  playing(): boolean
  /** The map on the canvas, `null` without one. */
  shownMapId(): string | null
  selection(): readonly string[]
  select(placementIds: readonly string[]): void
  /** What the camera shows of `mapId` is the person's own view from now on. */
  keepView(mapId: string): void
  /** Give the person the tools and the pages for a map the run opened. The camera stays as it is. */
  takeUp(mapId: string): Promise<void>
}

/**
 * The end of a test run changes nothing on the screen but that the tools are
 * back: the map the hero went to last is the one that is edited then, seen
 * from where the game showed it.
 */
export class RunEnding {
  private _before: { readonly mapId: string | null; readonly selection: readonly string[] } | null = null
  private _hasOpened = false

  constructor(private readonly _ctx: RunEndingContext) {}

  /** A run is about to begin. Restart comes here again and changes nothing. */
  begins(): void {
    this._before ??= { mapId: this._ctx.shownMapId(), selection: this._ctx.selection() }
  }

  /** The run opened a map, be it the one it began on: nothing is chosen on it, and no tool knows it. */
  opened(): void {
    this._hasOpened = true
  }

  ended(): void {
    // Later: "Quit" ends a run from inside a frame of the engine, where neither widgets nor the map may change.
    queueMicrotask(() => void this._settle())
  }

  private async _settle(): Promise<void> {
    const { _ctx: ctx, _before: before, _hasOpened: hasOpened } = this
    if (!before || ctx.playing()) return
    this._before = null
    this._hasOpened = false
    const shown = ctx.view() === 'map' ? ctx.shownMapId() : null
    if (shown === null) return
    ctx.keepView(shown)
    if (!hasOpened) return
    await ctx.takeUp(shown)
    // What is chosen by now was chosen by the person.
    const isAsLeft = ctx.shownMapId() === shown && !ctx.playing() && ctx.selection().length === 0
    if (isAsLeft && shown === before.mapId && before.selection.length > 0) ctx.select(before.selection)
  }
}
