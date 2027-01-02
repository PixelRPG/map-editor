import { wasAway } from '../services/frame-steps.ts'

/** No step between two looks counts for more: this device stood still then, and what came meanwhile is heard after it. */
const LONGEST_STEP_MS = 1000
/** The same where half a second decides. Two long frames in a row would take most of it, though newer words wait to be read. */
const LONGEST_FRAME_MS = 100

/**
 * How much of a frame counts for a hero who walks by what another device said, at both ends of the line. After a sleep
 * the button may be up long since and the run elsewhere: that counts in full, until they hear how it is.
 */
export const frameAwake = (frameMs: number): number =>
  wasAway(frameMs) ? frameMs : Math.min(frameMs, LONGEST_FRAME_MS)

/**
 * For how long nothing has come from another device. It counts the time this one was awake to hear it, and
 * not the clock on the wall: by that alone a slow phone that stands still for three seconds would take everybody
 * for gone, though their words already wait to be read.
 */
export class Silence {
  private _ms = 0

  /** `countedMs` says how much a step between two looks counts that took so long. */
  constructor(
    private lookedAt: number,
    private readonly countedMs = (stepMs: number): number => Math.min(stepMs, LONGEST_STEP_MS),
  ) {}

  get ms(): number {
    return this._ms
  }

  /** Something came. */
  end(): void {
    this._ms = 0
  }

  /** Look again, with every frame. */
  look(nowMs: number): void {
    this._ms += this.countedMs(nowMs - this.lookedAt)
    this.lookedAt = nowMs
  }
}
