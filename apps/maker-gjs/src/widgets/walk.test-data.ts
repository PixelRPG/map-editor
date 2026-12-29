/**
 * How long a test may take that looks at every page or every dialog. One
 * computer of CI takes twice as long as another: this is for a walk that is
 * stuck, not for a slow one.
 */
export const WALK_LIMIT = { pages: 40_000, dialogs: 60_000 } as const
/** More than both may take together, so that the one that is late says so and not all of them. */
export const WALKS_LIMIT = WALK_LIMIT.pages + WALK_LIMIT.dialogs + 5_000
/** So much earlier a walk gives up by itself and says where it is: the test would only say that it took too long. */
export const WALK_GIVES_UP_EARLIER = 2_000

/** How many of the longest places a walk that ran out of time tells. */
const LONGEST = 3

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

/**
 * Where a walk through many places is and what it does there. One that runs out
 * of time says so by itself: a test only knows that it took too long, and slow
 * everywhere looks the same from there as stuck in one place.
 */
export class Walk {
  private readonly _began = Date.now()
  private readonly _seen: { readonly place: string; readonly ms: number }[] = []
  private _place = 'the start'
  private _placeSince = this._began
  private _step = 'nothing yet'
  private _stepSince = this._began
  private _isOver = false

  /** Goes on to `place` and does `step` there. */
  at(place: string, step: string): void {
    const now = Date.now()
    this._seen.push({ place: this._place, ms: now - this._placeSince })
    this._place = place
    this._placeSince = now
    this.does(step)
  }

  /** The next thing at the same place. Throws once the time is over, or the walk would go on under the next test. */
  does(step: string): void {
    if (this._isOver) throw new Error(`The walk was over before: ${step}`)
    this._step = step
    this._stepSince = Date.now()
  }

  /** Goes the way, for `ms` at most. */
  async within<T>(ms: number, way: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const end = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        this._isOver = true
        reject(new Error(this.report(ms)))
      }, ms)
    })
    try {
      return await Promise.race([way(), end])
    } finally {
      clearTimeout(timer)
    }
  }

  /** In one line: the recap of a run shows no more of a message. */
  report(ms: number): string {
    const now = Date.now()
    const longest = this._seen.toSorted((a, b) => b.ms - a.ms).slice(0, LONGEST)
    return [
      `Not done after ${seconds(ms)}: at "${this._place}" for ${seconds(now - this._placeSince)}`,
      `in the step "${this._step}" for ${seconds(now - this._stepSince)}`,
      `${this._seen.length} places before it took ${seconds(this._placeSince - this._began)}`,
      `the longest: ${longest.map(({ place, ms: took }) => `${place} ${seconds(took)}`).join(', ')}`,
    ].join('; ')
  }
}
