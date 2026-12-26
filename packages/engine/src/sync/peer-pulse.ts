/** Beats without a word before the other side counts as out of reach. An app that opens a big map says nothing for 2–3 s. */
const QUIET_BEATS = 5
/** The same when the signalling line went down, too: that is what a closed or killed app looks like. */
const GONE_BEATS = 3

export interface PeerPulseOptions {
  beatMs: number
  /** Tell the other side that we are there. */
  send: () => void
  /** The other side fell silent, or spoke again. */
  onQuiet: (quiet: boolean) => void
  /** The other side is not there any more. */
  onGone: () => void
}

/**
 * Notices within seconds that nobody is on the other side any more. WebRTC
 * alone takes about 26 s to find that out.
 *
 * Silence alone never ends a session, because a busy app is silent as well;
 * it is only shown. Silence after the signalling line was cut does: the system
 * cuts it when the app is gone. A relay that drops the line while both are
 * still talking does no harm.
 *
 * Counted in our own beats and not in time: after a pause of our own there is
 * one late beat, and the messages that waited are read before the next.
 */
export class PeerPulse {
  private timer: ReturnType<typeof setInterval> | null = null
  private silentBeats = 0
  private quiet = false
  /** Beats since the signalling line went down; `null` while it is up. */
  private beatsSinceCut: number | null = null
  private listeners: Array<() => void> = []

  constructor(private readonly opts: PeerPulseOptions) {}

  start(): void {
    this.timer ??= setInterval(() => this.beat(), this.opts.beatMs)
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  /** Whether the other side said a word in the last `beats`, or does so in the next. */
  isHeardWithin(beats: number): Promise<boolean> {
    if (this.silentBeats >= beats) return Promise.resolve(false)
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), beats * this.opts.beatMs)
      this.listeners.push(() => {
        clearTimeout(timer)
        resolve(true)
      })
    })
  }

  /** Anything at all came from the other side. */
  heard(): void {
    this.silentBeats = 0
    for (const tell of this.listeners.splice(0)) tell()
    // What was still under way when the line was cut proves nothing.
    if (this.beatsSinceCut !== null && this.beatsSinceCut >= 2) this.beatsSinceCut = null
    this.setQuiet(false)
  }

  lineCut(): void {
    this.beatsSinceCut = 0
  }

  private beat(): void {
    this.opts.send()
    this.silentBeats++
    if (this.beatsSinceCut !== null) {
      this.beatsSinceCut++
      if (this.silentBeats >= GONE_BEATS) {
        this.stop()
        this.opts.onGone()
        return
      }
    }
    if (this.silentBeats >= QUIET_BEATS) this.setQuiet(true)
  }

  private setQuiet(quiet: boolean): void {
    if (this.quiet === quiet) return
    this.quiet = quiet
    this.opts.onQuiet(quiet)
  }
}
