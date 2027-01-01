import GLib from '@girs/glib-2.0'
import { beyondBorder } from '@pixelrpg/engine'
import type { AtlasCanvas, Engine, MapSpot } from '@pixelrpg/gjs'

/** Somebody who goes on zooming towards a map does it again within this time. */
const REST_MS = 200

/** After this the map is opened as from a button, whatever is missing: that says what went wrong. */
const PATIENCE_MS = 5000

/** What a line at the border tells: zooming on leads into a map, or out to World. */
export type BorderHint = 'in' | 'out'

export interface MapPassageContext {
  canvas(): AtlasCanvas
  /** The engine of the open map. */
  engine(): Engine | null
  /** Nothing lies over World and nothing else goes on there. */
  isWorldFree(): boolean
  /** The same for the open map: no run, no stroke, nothing on its way. */
  isMapFree(): boolean
  /** Whether this map may be opened now. `false` has said why. */
  mayEnter(mapId: string): boolean
  /** An engine with `mapId` behind World, `null` when it did not come up. One whose run lies there goes on to it. */
  warmUp(mapId: string): Promise<Engine | null>
  letGo(): void
  /** Nobody zooms towards a map any more, so the one behind World need not be drawn for that. */
  settled(): void
  /** Open the map at this spot. */
  open(mapId: string, spot: MapSpot | null): void
  /** Go back to World, which shows the map in the same place and as large. */
  leave(spot: MapSpot | null): void
  hint(which: BorderHint | null): void
}

/** A map somebody zoomed into, whose engine still draws behind World. */
interface Entering {
  readonly mapId: string
  readonly since: number
  /** `undefined` until it was asked for. */
  engine?: Promise<unknown> | Engine
  /** What the engine was told to show, and how many frames it drew of that. */
  looksAt: string
  frames: number
  stopCounting?: () => void
}

const now = () => GLib.get_monotonic_time() / 1000

/**
 * Zooming leads from World into a map and out again. World's own picture stays
 * until the map behind it is really drawn in the same place, so that one sees a
 * single movement; an engine that is up before the border is reached makes that short.
 */
export class MapPassage {
  private _entering: Entering | null = null
  private _tick = 0
  private _restTimer = 0
  private _hinted: { which: BorderHint; mapId: string | null } | null = null
  private _leaveIdle = 0

  constructor(private readonly ctx: MapPassageContext) {}

  start(): void {
    this.ctx.canvas().wayIn = {
      mayEnter: () => this.ctx.isWorldFree(),
      came: (at, mapId) => {
        if (at === 'reached') this._hint('in', mapId)
        else if (this.ctx.mayEnter(mapId)) this._enter(mapId)
      },
    }
  }

  /** Whether a map is about to be opened. */
  get isEntering(): boolean {
    return this._entering !== null
  }

  /** The camera of World moved. */
  worldMoved(): void {
    const canvas = this.ctx.canvas()
    if (this._entering && !canvas.isStillAt(this._entering.mapId)) this._giveUp()
    if (this._hinted?.which === 'in' && !canvas.isStillAt(this._hinted.mapId ?? '')) this._hint(null)
    if (this._restTimer) GLib.source_remove(this._restTimer)
    this._restTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REST_MS, () => {
      // An engine takes its time to come up, and would hold up a hand that moves.
      if (canvas.moving) return GLib.SOURCE_CONTINUE
      this._restTimer = 0
      this._lookAhead()
      return GLib.SOURCE_REMOVE
    })
  }

  /** The camera of the open map moved. */
  mapZoomed(zoom: number): void {
    const border = this.ctx.engine()?.borderOut() ?? null
    if (this._hinted?.which === 'out' && (border === null || zoom > border + 1e-6)) this._hint(null)
  }

  /** The engine behind World has an older project now. */
  projectChanged(): void {
    this.ctx.letGo()
  }

  /** Another page: nobody waits any more, and only a map that is opened can use the engine behind World. */
  pageChanged(isMap: boolean): void {
    this._giveUp()
    this._hint(null)
    if (!isMap) this.ctx.letGo()
  }

  stop(): void {
    this._giveUp()
    for (const id of [this._restTimer, this._leaveIdle]) if (id) GLib.source_remove(id)
    this._restTimer = 0
    this._leaveIdle = 0
    this.ctx.letGo()
  }

  /** Give a new engine its way out. */
  wire(engine: Engine): void {
    engine.setWayOut({
      mayLeave: () => this.ctx.isMapFree(),
      came: (at, fingers) => {
        if (at === 'reached') this._hint('out', null)
        else this._leave(fingers)
      },
    })
  }

  private _lookAhead(): void {
    if (this._entering || this.ctx.engine()) return
    const mapId = this.ctx.canvas().mapAhead
    if (!mapId) {
      this.ctx.letGo()
      return
    }
    void this.ctx.warmUp(mapId).then((engine) => {
      // Its tiles are drawn by the time one goes on.
      const spot = engine && this.ctx.canvas().spotOf(mapId, true)
      if (spot) engine.lookAtSpot(spot)
    })
  }

  private _hint(which: BorderHint | null, mapId: string | null = null): void {
    this._hinted = which && { which, mapId }
    this.ctx.hint(which)
  }

  private _enter(mapId: string): void {
    this._giveUp()
    this._hint(null)
    this._entering = { mapId, since: now(), looksAt: '', frames: 0 }
    const canvas = this.ctx.canvas()
    this._tick = canvas.add_tick_callback(() => {
      if (this._entering && this._isReady(this._entering)) this._open(this._entering)
      return this._entering ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE
    })
  }

  /** Whether the map lies drawn where World shows it. */
  private _isReady(entering: Entering): boolean {
    const canvas = this.ctx.canvas()
    if (now() - entering.since > PATIENCE_MS) return true
    // What the fingers began ends before the engine takes the time of the window.
    if (canvas.isEasing) return false
    const { engine } = entering
    if (engine === undefined) {
      entering.engine = this.ctx.warmUp(entering.mapId).then((up) => {
        entering.engine = up ?? undefined
        // Without one a button says why, as ever.
        if (!up && this._entering === entering) this._open(entering)
        const stop = up?.onFrame(() => void entering.frames++)
        if (stop) entering.stopCounting = stop
      })
      return false
    }
    if (engine instanceof Promise) return false
    // The project changed in between, and took the engine with it.
    if (engine.unusable) {
      entering.engine = undefined
      return false
    }
    const spot = canvas.spotOf(entering.mapId, true)
    const looksAt = JSON.stringify(spot)
    if (spot && looksAt !== entering.looksAt) {
      entering.looksAt = looksAt
      entering.frames = 0
      engine.lookAtSpot(spot)
      return false
    }
    return entering.frames > 0 && engine.isMapDrawn()
  }

  private _open({ mapId }: Entering): void {
    const spot = this.ctx.canvas().spotOf(mapId, true)
    this._giveUp()
    this.ctx.open(mapId, spot)
  }

  private _giveUp(): void {
    if (!this._entering) return
    this._entering.stopCounting?.()
    this._entering = null
    if (this._tick) this.ctx.canvas().remove_tick_callback(this._tick)
    this._tick = 0
    this.ctx.settled()
  }

  private _leave(fingers: { x: number; y: number } | null): void {
    const engine = this.ctx.engine()
    const border = engine?.borderOut()
    if (!engine || !border || this._leaveIdle) return
    this._hint(null)
    // Not inside the gesture of the engine, which goes with the page.
    this._leaveIdle = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
      this._leaveIdle = 0
      // A run may have begun since.
      if (this.ctx.engine() !== engine || engine.borderOut() === null) return GLib.SOURCE_REMOVE
      const canvas = this.ctx.canvas()
      this.ctx.leave(engine.getSpot())
      canvas.swallowWheel()
      if (fingers) canvas.easeTo(beyondBorder(border, -1), fingers)
      return GLib.SOURCE_REMOVE
    })
  }
}
