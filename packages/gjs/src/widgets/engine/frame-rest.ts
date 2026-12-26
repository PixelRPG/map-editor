type Frame = (time: number) => void

export interface FrameRestHost {
  /** Ask for the next frame of the screen. */
  request(frame: Frame): number
  cancel(id: number): void
  /** Call back after that time; returns how to take it back. */
  later(ms: number, callback: () => void): () => void
  now(): number
  /** Whether the frame just drawn was the same as the one before. */
  isStill(): boolean
  /** Whether it may rest at all: a game that runs may not. */
  mayRest(): boolean
  /** How long after the frame just drawn began an animation in sight goes on; `Infinity` without one. */
  untilNextPicture(): number
}

/** So long nothing may move before the engine rests. */
export const REST_AFTER_MS = 1000
/** Resting, it still looks this often whether something changed that nobody told it of. */
export const LOOK_EVERY_MS = 250
/** Handed out for a frame that waits; the screen counts from 1. */
const HELD_ID = -1

/**
 * Lets the engine rest while the picture stands still. Excalibur draws sixty
 * times a second whatever happens, also a map nobody touches, and that took a
 * third of a fast processor and all of a slow one from the rest of the editor.
 *
 * It sits between Excalibur and the screen: a frame asked for while it rests is
 * held back until {@link wake}, the next step of an animation, or the next look.
 * Water with five pictures a second needs no sixty. Any other change is followed
 * by one more frame at once, and if that differs too it is a movement and wakes it.
 */
export class FrameRest {
  private awakeUntil: number
  private held: Frame | null = null
  private stopWaiting: (() => void) | null = null
  private changedInRow = 0
  private isDrawing = false
  /** When the next step of an animation is due. */
  private dueAt = Number.POSITIVE_INFINITY
  /** The last frame that could tell a movement from such a step. */
  private comparedAt = 0
  /** How long the last frame took. */
  private cost = 0

  constructor(private readonly host: FrameRestHost) {
    this.awakeUntil = host.now() + REST_AFTER_MS
    console.log(`REST ${this.me} made now=${Math.round(this.host.now()) % 1000000}`)
  }

  static made = 0
  private me = ++FrameRest.made
  log: string[] = []
  private n = 0
  private pend = 0
  private t(m: string) { this.log.push(`${Math.round(this.host.now()) % 1000000} ${m} held=${!!this.held} pend=${this.pend} timer=${!!this.stopWaiting} awake=${Math.round(this.awakeUntil - this.host.now())} draw=${this.isDrawing}`); if (this.log.length > 60) this.log.shift() }
  request(frame: Frame): number {
    this.t('request')
    if (!this.host.mayRest() || this.host.now() < this.awakeUntil) return this.ask(frame)
    // Excalibur asks before it draws; how long to wait is known after.
    this.held = frame
    return HELD_ID
  }

  cancel(id: number): void {
    this.t('cancel ' + id)
    console.log(`REST ${this.me} cancel ${id} held=${!!this.held} pend=${this.pend} now=${Math.round(this.host.now()) % 1000000}`)
    if (id === HELD_ID) this.drop()
    else this.host.cancel(id)
  }

  /** Somebody did something: draw at once, and go on for a while. */
  wake(): void {
    this.t('wake')
    this.awakeUntil = this.host.now() + REST_AFTER_MS
    if (!this.isDrawing) this.release()
  }

  /** Forget the frame that waits. */
  drop(): void {
    this.stopWaiting?.()
    this.stopWaiting = null
    this.held = null
  }

  private release(): void {
    const frame = this.held
    this.drop()
    if (frame) this.ask(frame)
  }

  private ask(frame: Frame): number {
    const n = ++this.n
    this.pend = n
    this.t('ask ' + n)
    return this.host.request((time) => {
      if (this.pend === n) this.pend = 0
      this.t('frame ' + n)
      const begun = this.host.now()
      this.isDrawing = true
      try {
        frame(time)
      } finally {
        this.isDrawing = false
      }
      this.compare(begun, this.host.isStill())
      const now = this.host.now()
      if (this.changedInRow > 1) this.awakeUntil = now + REST_AFTER_MS
      // The animations stand where they stood when the frame began.
      this.dueAt = this.host.mayRest() ? begun + this.host.untilNextPicture() : Number.POSITIVE_INFINITY
      this.cost = now - begun
      if (this.held) this.wait()
    })
  }

  /**
   * Count the changes nothing explains. A step of an animation explains one, but
   * where much is animated each frame has one, and a movement must not hide behind
   * them: now and then such a frame is followed by another at once as well, less
   * often where frames take long.
   */
  private compare(at: number, isStill: boolean): void {
    const isStep = at >= this.dueAt - 1
    const isLate = at - this.comparedAt >= Math.max(LOOK_EVERY_MS, 8 * this.cost)
    if (!isStep || isLate) this.comparedAt = at
    if (isStill) this.changedInRow = 0
    else if (!isStep) this.changedInRow++
    else this.changedInRow = this.changedInRow === 0 && isLate ? 1 : 0
  }

  /**
   * Until the next look; not at all after a change, since the next frame says
   * whether it goes on. Even then by way of the clock: a widget that shows its
   * last frame again draws it too, and drops what is asked for meanwhile.
   */
  private wait(): void {
    const now = this.host.now()
    const isOver = this.changedInRow > 0 || now < this.awakeUntil
    // Where a frame takes long, it leaves the rest of the editor twice as much time.
    const pause = Math.min(LOOK_EVERY_MS, Math.max(this.dueAt - now, 2 * this.cost))
    this.stopWaiting?.()
    this.stopWaiting = this.host.later(isOver ? 0 : pause, () => this.release())
  }
}
