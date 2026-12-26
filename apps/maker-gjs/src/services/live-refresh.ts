import GLib from '@girs/glib-2.0'

/** After that long the engine has made a few ticks. */
const SETTLED_MS = 150

/** When what a run remembers is read again, so that no reader is too early or too often. */
export class LiveRefresh {
  private _liveRefreshQueued = false
  private _liveSettleId = 0

  constructor(private readonly _refresh: () => void) {}

  /**
   * One refresh per burst of flag events, after the engine's own listeners
   * have stored the value: an action that sets three flags redraws once,
   * and a panel edit is never read back before the save record has it.
   */
  schedule(): void {
    if (this._liveRefreshQueued) return
    this._liveRefreshQueued = true
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._liveRefreshQueued = false
      this._refresh()
      return GLib.SOURCE_REMOVE
    })
    this.afterTick()
  }

  /**
   * `StateSystem` resolves a thing's state on the next engine tick, after
   * the flag event (or the run start) that changed it, so the first read
   * still shows the old state. One more read a few frames later lets the
   * "Active now" badge catch up.
   */
  afterTick(): void {
    if (this._liveSettleId) GLib.source_remove(this._liveSettleId)
    this._liveSettleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLED_MS, () => {
      this._liveSettleId = 0
      this._refresh()
      return GLib.SOURCE_REMOVE
    })
  }

  /** The window goes: what was still to come would read for nobody. */
  stop(): void {
    if (this._liveSettleId) GLib.source_remove(this._liveSettleId)
    this._liveSettleId = 0
  }
}
