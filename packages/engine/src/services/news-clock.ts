import type { Scene } from 'excalibur'
import { isPlayerBusy, NEWS_CALM_MS, NEWS_LINE_MS, NEWS_READ_MS } from './player-busy.ts'

/** A line that is told, and how long it has been there to read. */
interface ToldLine {
  shownMs: number
}

/**
 * When a line of news is on the screen: once nothing else has gone on for a
 * moment, and for as long as it takes to read. One that is covered before that
 * comes again from the beginning. Which line it is, and what else ends it, is
 * for the system that tells it.
 */
export class NewsClock {
  private calmMs = 0
  private _isBusy = false

  /** The moment of calm begins now. */
  startOver(): void {
    this.calmMs = 0
  }

  /** Whether something covered the line in this frame. */
  get isBusy(): boolean {
    return this._isBusy
  }

  /** Whether a line may be on the screen in this frame. */
  get isCalm(): boolean {
    return this.calmMs >= NEWS_CALM_MS
  }

  /** The first word of each frame. `true`: `line` is covered and was there for long enough, so it goes. */
  pass(scene: Scene, line: ToldLine | null, elapsedMs: number): boolean {
    this._isBusy = isPlayerBusy(scene)
    this.calmMs = this._isBusy ? 0 : this.calmMs + elapsedMs
    if (!this._isBusy || !line) return false
    const isRead = line.shownMs >= NEWS_READ_MS
    line.shownMs = 0
    return isRead
  }

  /** `line` was on the screen for that long. `true`: it has had its time, `ms`, and goes. */
  show(line: ToldLine, elapsedMs: number, ms = NEWS_LINE_MS): boolean {
    line.shownMs += elapsedMs
    if (line.shownMs < ms) return false
    line.shownMs = 0
    return true
  }
}
