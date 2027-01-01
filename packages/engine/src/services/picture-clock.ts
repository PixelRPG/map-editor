/** The time all pictures that move on one screen go by, so they take their steps in the same moments. */
export interface PictureClock {
  ms: number
  /** Somebody wants no motion: each shows the picture it is of. */
  isStill: boolean
}

const clocks = new WeakMap<object, PictureClock>()

/** The clock of the screen that is drawn through `context`. It stands until somebody turns it. */
export function pictureClockOf(context: object): PictureClock {
  let clock = clocks.get(context)
  if (!clock) {
    clock = { ms: 0, isStill: false }
    clocks.set(context, clock)
  }
  return clock
}
