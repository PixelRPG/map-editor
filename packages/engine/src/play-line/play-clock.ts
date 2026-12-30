/** So long after the leader the picture is, so that the next state is there when it is wanted. */
export const LATE_MS = 100
/** So fast it gives way when the line has become slower, or one clock runs faster than the other. */
const DRIFT = 0.02

/**
 * What time it is in the picture of somebody who looks on: that of the leader,
 * {@link LATE_MS} ago. The leader has one of its own for each guest who plays
 * (`HandsIn`). Nobody asks the other side for it: of all messages the
 * one that was under way for the shortest time says it best. It never goes back.
 */
export class PlayClock {
  /** Our clock minus theirs, with the shortest way in it. */
  private ahead: number | null = null
  private heardAt = 0
  private last = Number.NEGATIVE_INFINITY

  constructor(private readonly lateMs = LATE_MS) {}

  /** Something came at `now` that was sent at `atMs`. */
  hear(atMs: number, now: number): void {
    const ahead = now - atMs
    const allowed = this.ahead === null ? ahead : this.ahead + Math.max(0, now - this.heardAt) * DRIFT
    this.ahead = Math.min(ahead, allowed)
    this.heardAt = now
  }

  /** The time of the picture on the clock of the leader; `null` before anything came. */
  at(now: number): number | null {
    if (this.ahead === null) return null
    this.last = Math.max(this.last, now - this.ahead - this.lateMs)
    return this.last
  }
}
