import type { Engine } from 'excalibur'

/** Work that is done bit by bit; a `yield` is a place where it may be left lying for a while. */
export type Bits<T> = Generator<void, T, void>

/** So long a slice lasts before the next one waits for its turn. */
export const SLICE_MS = 4

export interface Turns {
  /** Comes back when it is time for the next slice. */
  next(): Promise<void>
  /** `false` = nobody wants it any more, and the rest is not done. */
  isWanted(): boolean
  now(): number
}

/** Do all of `bits` at once. */
export function atOnce<T>(bits: Bits<T>): T {
  for (;;) {
    const { done, value } = bits.next()
    if (done) return value
  }
}

/** Do `bits` in slices of {@link SLICE_MS}, or a little longer: a bit is never cut. `null` = it was not wanted any more. */
export async function inSlices<T>(bits: Bits<T>, turns: Turns): Promise<{ readonly made: T } | null> {
  let began = turns.now()
  for (;;) {
    const { done, value } = bits.next()
    if (done) return { made: value }
    if (turns.now() - began < SLICE_MS) continue
    await turns.next()
    if (!turns.isWanted()) return null
    began = turns.now()
  }
}

/** A frame comes sooner. This is for a page nobody looks at, whose frames stand still. */
export const LONGEST_TURN_MS = 50

/** A slice in each frame of `engine`; where it has none, one after the other. */
export function frameTurns(engine: Engine, isWanted: () => boolean): Turns {
  return {
    isWanted,
    now: () => performance.now(),
    next: () =>
      new Promise((resolve) => {
        const goOn = () => {
          clearTimeout(timer)
          frame.close()
          resolve()
        }
        const frame = engine.on('postframe', goOn)
        const timer = setTimeout(goOn, engine.isRunning ? LONGEST_TURN_MS : 0)
      }),
  }
}
