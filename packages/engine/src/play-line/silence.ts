/** No step between two looks counts for more: this device stood still then, and what came meanwhile is heard after it. */
const LONGEST_STEP_MS = 1000

/**
 * For how long nothing has come from another device, as far as this one was awake to hear it.
 * By the clock alone a slow phone that stands still for three seconds would take everybody for gone,
 * though their words already wait to be read.
 */
export class Silence {
  private _ms = 0

  constructor(private lookedAt: number) {}

  get ms(): number {
    return this._ms
  }

  /** Something came. */
  end(): void {
    this._ms = 0
  }

  /** Look again, with every frame. */
  look(nowMs: number): void {
    this._ms += Math.min(nowMs - this.lookedAt, LONGEST_STEP_MS)
    this.lookedAt = nowMs
  }
}
