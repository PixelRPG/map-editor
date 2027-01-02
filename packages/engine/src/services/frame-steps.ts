import type { Clock } from 'excalibur'

/**
 * The time a run takes from a frame. Excalibur moves everything once a frame
 * and looks for walls once after it, so on a slow device a body lands behind
 * them; and it counts a frame over 200 ms as 1 ms. Here a long frame counts in
 * full up to {@link LONGEST_FRAME_MS}, and a run takes it in steps no longer
 * than {@link LONGEST_STEP_MS}. A frame at 60 or at 40 a second is one step.
 */

/** In one step a body at 20 tiles a second goes half a tile, less than what it could jump over. */
export const LONGEST_STEP_MS = 25
/** A frame that took longer counts as this: the game gets slower, but goes on. */
const LONGEST_FRAME_MS = 250
/** Nobody watched for that long (a hidden tab, a laptop asleep, a map loading), so it was no frame. */
const AWAY_MS = 1000
/** What the first frame after that counts. */
const FIRST_FRAME_MS = 1000 / 60

/** Whether this device slept, or nobody saw the game, for the `passedMs` from one frame to the next. */
export const wasAway = (passedMs: number): boolean => passedMs > AWAY_MS

/** How long a frame counts that took `passedMs`. */
export function frameLength(passedMs: number): number {
  if (!(passedMs > 0)) return 1
  if (wasAway(passedMs)) return FIRST_FRAME_MS
  return Math.min(passedMs, LONGEST_FRAME_MS)
}

/** Into how many equal steps a run cuts a frame of that length. */
export function stepsIn(elapsedMs: number): number {
  return Math.max(1, Math.ceil(elapsedMs / LONGEST_STEP_MS))
}

/** The step a run is in: `[fromMs, toMs]` is the time of the frame on the clock of `performance.now()`. */
export interface FrameStep {
  readonly fromMs: number
  readonly toMs: number
  readonly index: number
  readonly count: number
}

const ONE_STEP: FrameStep = { fromMs: 0, toMs: 0, index: 0, count: 1 }
const steps = new WeakMap<object, FrameStep>()

/** The step the frame of `engine` is in; the only one of a frame that is not cut. */
export function frameStep(engine: object): FrameStep {
  return steps.get(engine) ?? ONE_STEP
}

/** Begin a step of the frame. */
export function enterStep(engine: object, index: number, count: number): void {
  const { fromMs, toMs } = frameStep(engine)
  steps.set(engine, { fromMs, toMs, index, count })
}

/** Begin a frame that ends now and counts `elapsedMs`. */
export function enterFrame(engine: object, nowMs: number, elapsedMs: number): void {
  steps.set(engine, { fromMs: nowMs - elapsedMs, toMs: nowMs, index: 0, count: 1 })
}

/**
 * Let the clock of `engine` count frames by {@link frameLength}. `update()` is
 * the one place where Excalibur takes a length from outside; its own rule
 * (`elapsed > 200` is 1) is not to be set.
 */
export function steadyClock(engine: { readonly clock: Clock }, afterFrame?: () => void): void {
  // Protected, for a clock of one's own: the engine makes this one, and all of it but the length is right.
  const clock = engine.clock as unknown as { now(): number; update(overrideMs?: number): void }
  const { update } = clock
  let lastMs = clock.now()
  clock.update = (overrideMs) => {
    const nowMs = clock.now()
    const elapsedMs = overrideMs || frameLength(nowMs - lastMs)
    lastMs = nowMs
    enterFrame(engine, nowMs, elapsedMs)
    update.call(clock, elapsedMs)
    afterFrame?.()
  }
}

/** On which step of the frame something of that moment falls. Before the frame is the first one, after it the last. */
export function stepAt({ fromMs, toMs, count }: FrameStep, atMs: number): number {
  if (count === 1 || !(toMs > fromMs)) return 0
  return Math.max(0, Math.min(count - 1, Math.floor(((atMs - fromMs) / (toMs - fromMs)) * count)))
}

/** Later than any `performance.now()`, so it was `Date.now()`: the events of GJS have that. */
const EPOCH_MS = 1e11

/** When an event of an input device happened, on the clock of `performance.now()`. */
export function eventTime(
  event: { readonly timeStamp?: number } | null | undefined,
  nowMs = performance.now(),
): number {
  const at = event?.timeStamp
  if (!at) return nowMs
  return at > EPOCH_MS ? nowMs - (Date.now() - at) : at
}
