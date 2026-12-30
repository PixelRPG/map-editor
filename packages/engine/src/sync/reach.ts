/** So long they are out of reach while the line is open, and we look for another way. A line whose network is gone notices only after half a minute. */
const PATIENCE_MS = 5_000
/** Between two looks nobody waits so long: the device slept. */
const SLEPT_MS = 10_000
/** So long after that the line has to say something. */
const WAKE_MS = 2_000

/**
 * - `there`: they are heard
 * - `woke`: this device slept just now. Ask for a word, for a line that broke in its sleep says nothing of it
 * - `unsure`: it was asked for that word, and has a moment for it
 * - `silent`: the line is open and they say nothing
 * - `gone`: that takes too long, and nothing comes over this line any more
 */
export type ReachNow = 'there' | 'woke' | 'unsure' | 'silent' | 'gone'

/** Whether the other side of a line is still there, by what is heard and by the clock on the wall: any other stands still while a device sleeps. */
export class Reach {
  /** When they were there the last time. */
  heardAt = 0
  private silentSince: number | null = null
  private wokeAt: number | null = null
  private lookedAt: number

  constructor(private readonly now: () => number = Date.now) {
    this.lookedAt = now()
  }

  get isSilent(): boolean {
    return this.silentSince !== null
  }

  /** The first word over a line that is new. */
  begin(): void {
    this.silentSince = null
    this.beginLooking()
    this.heard()
  }

  /** Nobody looked for a while, though this device did not sleep. */
  beginLooking(): void {
    this.lookedAt = this.now()
  }

  heard(): void {
    this.heardAt = this.now()
    this.wokeAt = null
  }

  /** The line says that they are silent, or that they are there again. */
  link(isSilent: boolean): void {
    this.silentSince = isSilent ? this.now() : null
  }

  /** Call it every second or more often. */
  look(): ReachNow {
    const now = this.now()
    const hasSlept = now - this.lookedAt > SLEPT_MS
    this.lookedAt = now
    if (hasSlept) {
      this.wokeAt = now
      return 'woke'
    }
    if (this.wokeAt !== null) return now - this.wokeAt > WAKE_MS ? 'gone' : 'unsure'
    if (this.silentSince === null) return 'there'
    return now - this.silentSince > PATIENCE_MS ? 'gone' : 'silent'
  }
}
