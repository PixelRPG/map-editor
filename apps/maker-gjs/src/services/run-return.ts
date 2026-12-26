import type { ViewName } from './view-mode-map.ts'

export interface RunReturnContext {
  view(): ViewName | null
  playing(): boolean
  /** The map on the canvas, `null` without one. */
  shownMapId(): string | null
  hasMap(mapId: string): boolean
  /** Which map the editor is on, while no map is shown. */
  setCurrentMap(mapId: string | null): void
  openMap(mapId: string, ready: () => void): void
  selection(): readonly string[]
  select(placementIds: readonly string[]): void
  /** The map before the run is gone: the one the run ended on is the person's now. */
  stay(mapId: string): void
}

/**
 * The way back from a test run. Doors and saves lead to other maps, and the
 * hero does not choose for the person which one they work on.
 */
export class RunReturn {
  private _before: { readonly mapId: string | null; readonly selection: readonly string[] } | null = null

  constructor(private readonly _ctx: RunReturnContext) {}

  /** A run begins on the map `mapId` was left for. Restart comes here again and changes nothing. */
  began(mapId: string | null): void {
    this._before ??= { mapId, selection: this._ctx.selection() }
  }

  ended(): void {
    // Later: "Quit" ends a run from inside a frame of the engine, and a map cannot go in the middle of it.
    queueMicrotask(() => {
      const before = this._before
      if (!before || this._ctx.playing()) return
      this._before = null
      this._goBack(before)
    })
  }

  private _goBack({ mapId, selection }: NonNullable<typeof this._before>): void {
    const { _ctx: ctx } = this
    if (ctx.view() !== 'map') {
      if (mapId === null || ctx.hasMap(mapId)) ctx.setCurrentMap(mapId)
      return
    }
    const shown = ctx.shownMapId()
    if (mapId === shown || shown === null) return
    if (mapId === null || !ctx.hasMap(mapId)) {
      ctx.stay(shown)
      return
    }
    ctx.openMap(mapId, () => {
      if (ctx.shownMapId() === mapId && !ctx.playing() && selection.length > 0) ctx.select(selection)
    })
  }
}
