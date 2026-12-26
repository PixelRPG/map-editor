import GLib from '@girs/glib-2.0'

import { type EndOutOfReach, type NoEndYet, whyNoEnd } from './can-be-finished.ts'
import type { ReachInput } from './reach-world.ts'

type EndAnswer = EndOutOfReach | NoEndYet | null

/** How long one piece of work may hold up the window: well inside a frame. */
const PIECE_MS = 6

/**
 * Finds out whether a game can be finished without holding up the window. A
 * small game has its answer at once. A large one is walked through in pieces,
 * only while nothing else is to be done, and `onChange` tells when the answer
 * is another one than before; until then the last one holds.
 */
export class EndWatch {
  private _reason: EndAnswer = null
  private _path: string | null = null
  private _source = 0

  constructor(
    private readonly _onChange: () => void,
    private readonly _pieceMs = PIECE_MS,
  ) {}

  /** What is known by now of the game at `path`. Begins again each time: something may have changed. */
  look(path: string, input: ReachInput): EndAnswer {
    this.stop()
    if (path !== this._path) this._reason = null
    this._path = path
    const work = whyNoEnd(input)
    if (this._goOn(work)) return this._reason
    this._source = GLib.idle_add(GLib.PRIORITY_LOW, () => {
      const before = JSON.stringify(this._reason)
      if (!this._goOn(work)) return GLib.SOURCE_CONTINUE
      this._source = 0
      if (JSON.stringify(this._reason) !== before) this._onChange()
      return GLib.SOURCE_REMOVE
    })
    return this._reason
  }

  stop(): void {
    if (this._source) GLib.source_remove(this._source)
    this._source = 0
  }

  /** One piece; `true` once the answer is there. */
  private _goOn(work: Generator<void, EndAnswer>): boolean {
    const until = performance.now() + this._pieceMs
    do {
      const { done, value } = work.next()
      if (done) {
        this._reason = value
        return true
      }
    } while (performance.now() < until)
    return false
  }
}
