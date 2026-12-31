import type { Engine as ExcaliburEngine } from 'excalibur'

/** One frame of a game that runs as it should. */
export const FRAME_MS = 1000 / 60

/** What Excalibur keeps to itself of its clock. */
interface ClockInside {
  _running: boolean
  start(): void
  stop(): void
  now(): number
  update(elapsedMs: number): void
}

/**
 * The clock of an engine that goes on only when it is told to: a minute of the
 * game takes as long as it takes to work out, and the same steps give the same
 * game on every machine.
 */
export class HandClock {
  private nowMs: number
  private failure: unknown = null
  private readonly clock: ClockInside

  constructor({ clock }: Pick<ExcaliburEngine, 'clock'>) {
    // Its own start asks the page for the next frame, and here is no page.
    const inside = clock as unknown as ClockInside
    this.clock = inside
    // It lets no time go by before the moment it was made, so this one goes on from there.
    this.nowMs = inside.now()
    inside.start = () => {
      inside._running = true
    }
    inside.stop = () => {
      inside._running = false
    }
    inside.now = () => this.nowMs
    clock.setFatalExceptionHandler((error) => {
      this.failure = error
    })
  }

  /** One frame. @throws what went wrong in it, which Excalibur keeps to itself. */
  step(): void {
    this.nowMs += FRAME_MS
    this.clock.update(FRAME_MS)
    const failure = this.failure
    this.failure = null
    if (failure) throw failure
  }
}
