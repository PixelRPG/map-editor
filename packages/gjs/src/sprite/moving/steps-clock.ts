/** Something on a page that moves by itself. */
export interface OnTheClock {
  /** Whether anybody can see it. */
  isSeen(): boolean
  /** Somebody tapped on this one to see it move, which counts also where they want less motion. */
  isAskedFor?(): boolean
  /** Shows what is due at `ms`, and answers in how many ms it shows something else. */
  show(ms: number): number
  /** Shows the picture that stands still. */
  rest(): void
}

/** What the clock needs of the computer it is on. */
export interface ClockHost {
  now(): number
  /** Answers how to call it off. */
  later(ms: number, then: () => void): () => void
  /** Somebody wants less motion. */
  isStill(): boolean
}

/** However many steps there are, the pages are drawn at most so often for them. */
const LEAST_MS = 80
/** What came into sight is looked at so soon, once for everything that came with it. */
const SOON_MS = 50
/** A page that slides in is not seen at first. Nothing says when it is there, so it is looked for a few times. */
const LOOK_AGAIN_MS = 300
const MOST_LOOKS = 3
/** So long a turn holds the page up at most: the steps of a picture are worked out when it is first shown. The rest come next time. */
export const WORK_MS = 8

/**
 * One clock for all small pictures that move in lists, palettes and previews. It wakes when the next one of those in
 * sight takes a step, and not at all while none is in sight or nobody wants motion. All of them go by the same time,
 * so pictures with steps of the same length change in the same frame.
 */
export class StepsClock {
  private readonly all = new Set<OnTheClock>()
  private due = Number.POSITIVE_INFINITY
  private callOff: (() => void) | null = null
  private looksLeft = 0

  constructor(private readonly host: ClockHost) {}

  /** Whether it will wake. */
  get isGoing(): boolean {
    return this.callOff !== null
  }

  add(one: OnTheClock): void {
    this.all.add(one)
    this.look()
  }

  remove(one: OnTheClock): void {
    this.all.delete(one)
    if (this.all.size === 0) this.stop()
  }

  /** Something may have come into sight, or wants to move otherwise. */
  look(): void {
    if (this.all.size === 0) return
    this.looksLeft = MOST_LOOKS
    this.wakeIn(SOON_MS)
  }

  private wakeIn(ms: number): void {
    const due = this.host.now() + ms
    if (due >= this.due) return
    this.stop()
    this.due = due
    this.callOff = this.host.later(ms, () => this.turn())
  }

  private stop(): void {
    this.callOff?.()
    this.callOff = null
    this.due = Number.POSITIVE_INFINITY
  }

  private restButAskedFor(): OnTheClock[] {
    const asked = [...this.all].filter((one) => one.isAskedFor?.())
    for (const one of this.all) if (!asked.includes(one)) one.rest()
    return asked
  }

  private turn(): void {
    this.callOff = null
    this.due = Number.POSITIVE_INFINITY
    const moving = this.host.isStill() ? this.restButAskedFor() : [...this.all]
    if (moving.length === 0) return
    const ms = this.host.now()
    const seen = moving.filter((one) => one.isSeen())
    let next = Number.POSITIVE_INFINITY
    for (const one of seen) {
      if (this.host.now() - ms > WORK_MS) {
        next = 0
        break
      }
      next = Math.min(next, one.show(ms))
      // To the end of the row: after a turn that stopped early, those that waited come first.
      this.all.delete(one)
      this.all.add(one)
    }
    if (seen.length > 0) this.looksLeft = 0
    else if (this.looksLeft-- > 0) this.wakeIn(LOOK_AGAIN_MS)
    if (Number.isFinite(next)) this.wakeIn(Math.max(LEAST_MS, next))
  }
}
