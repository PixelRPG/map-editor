import GLib from '@girs/glib-2.0'

import type { ReachInput } from './reach-world.ts'
import { NO_ANSWERS, type WalkAnswers, walkAnswers } from './walk-answers.ts'

/** How long one piece of work may hold up the window: well inside a frame. */
const PIECE_MS = 6

/**
 * Finds out whether a game can be finished without holding up the window. A
 * small game has its answer at once. A large one is walked through in pieces,
 * only while nothing else is to be done, and `onChange` tells when the answer
 * is another one than before; until then the last one holds.
 */
export class EndWatch {
  private _answers: WalkAnswers = NO_ANSWERS
  private _path: string | null = null
  private _source = 0
  private _isTelling = false

  constructor(
    private readonly _onChange: () => void,
    private readonly _pieceMs = PIECE_MS,
  ) {}

  /**
   * What is known by now of the game at `path`. Begins again each time: something may have changed.
   * Only whoever comes back from `onChange` gets the answer as it is.
   */
  look(path: string, input: ReachInput): WalkAnswers {
    if (this._isTelling) return this._answers
    this.stop()
    if (path !== this._path) this._answers = NO_ANSWERS
    this._path = path
    const work = walkAnswers(input)
    if (this._goOn(work)) return this._answers
    this._source = GLib.idle_add(GLib.PRIORITY_LOW, () => {
      const before = JSON.stringify(this._answers)
      if (!this._goOn(work)) return GLib.SOURCE_CONTINUE
      this._source = 0
      if (JSON.stringify(this._answers) !== before) this._tell()
      return GLib.SOURCE_REMOVE
    })
    return this._answers
  }

  stop(): void {
    if (this._source) GLib.source_remove(this._source)
    this._source = 0
  }

  private _tell(): void {
    this._isTelling = true
    try {
      this._onChange()
    } finally {
      this._isTelling = false
    }
  }

  /** One piece; `true` once the answer is there. */
  private _goOn(work: Generator<void, WalkAnswers>): boolean {
    const until = performance.now() + this._pieceMs
    do {
      const { done, value } = work.next()
      if (done) {
        this._answers = value
        return true
      }
    } while (performance.now() < until)
    return false
  }
}
