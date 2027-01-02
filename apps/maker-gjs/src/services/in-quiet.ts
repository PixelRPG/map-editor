import GLib from '@girs/glib-2.0'

/** How long one piece of work may hold up the window: well inside a frame. */
export const PIECE_MS = 6

/**
 * Work that is done in pieces, and only while nothing else is to be done. Whoever needs what comes of it
 * sooner has it at once with {@link get}. `onDone` is for who waits, and is not called for `get`.
 */
export class InQuiet<T> {
  private _source: number
  private _made: { readonly made: T } | null = null

  constructor(
    private readonly _work: Generator<void, T, void>,
    onDone: (made: T) => void = () => {},
    private readonly _pieceMs = PIECE_MS,
  ) {
    this._source = GLib.idle_add(GLib.PRIORITY_LOW, () => {
      const done = this._piece(this._pieceMs)
      if (!done) return GLib.SOURCE_CONTINUE
      this._source = 0
      onDone(done.made)
      return GLib.SOURCE_REMOVE
    })
  }

  /** One piece now; `null` where that was not all. */
  tryNow(): { readonly made: T } | null {
    return this._finish(this._piece(this._pieceMs))
  }

  /** All of it now, or what was made already. */
  get(): T {
    for (;;) {
      const done = this._finish(this._piece(Number.POSITIVE_INFINITY))
      if (done) return done.made
    }
  }

  /** Nobody waits for it any more. */
  stop(): void {
    if (this._source) GLib.source_remove(this._source)
    this._source = 0
  }

  private _finish(done: { readonly made: T } | null): { readonly made: T } | null {
    if (done) this.stop()
    return done
  }

  private _piece(ms: number): { readonly made: T } | null {
    const until = performance.now() + ms
    while (!this._made) {
      const { done, value } = this._work.next()
      if (done) this._made = { made: value }
      else if (performance.now() >= until) return null
    }
    return this._made
  }
}
