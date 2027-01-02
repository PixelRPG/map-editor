import { InQuiet, PIECE_MS } from '../in-quiet.ts'
import type { ReachInput } from './reach-world.ts'
import { NO_ANSWERS, type WalkAnswers, walkAnswers } from './walk-answers.ts'

/**
 * Finds out whether a game can be finished without holding up the window. A
 * small game has its answer at once. A large one is walked through in pieces,
 * only while nothing else is to be done, and `onChange` tells when the answer
 * is another one than before; until then the last one holds.
 */
export class EndWatch {
  private _answers: WalkAnswers = NO_ANSWERS
  private _path: string | null = null
  private _walk: InQuiet<WalkAnswers> | null = null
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
    this._walk = new InQuiet(walkAnswers(input), (answers) => this._take(answers), this._pieceMs)
    this._answers = this._walk.tryNow()?.made ?? this._answers
    return this._answers
  }

  stop(): void {
    this._walk?.stop()
    this._walk = null
  }

  private _take(answers: WalkAnswers): void {
    const isNews = JSON.stringify(answers) !== JSON.stringify(this._answers)
    this._answers = answers
    if (!isNews) return
    this._isTelling = true
    try {
      this._onChange()
    } finally {
      this._isTelling = false
    }
  }
}
