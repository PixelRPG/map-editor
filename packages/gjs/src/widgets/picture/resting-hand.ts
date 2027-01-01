import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import type { HandPoint } from '@pixelrpg/drawing'

/** Milliseconds: who rests so long while the hand is still down wants something; who only slows down does not. */
const REST = 600

/**
 * Follows a hand that draws and tells when it rests, still down. A hand is never quite still, so `slop`
 * says how far it may tremble, in pixels of the screen: there it trembles, however near the picture is.
 */
export class RestingHand {
  private points: HandPoint[] = []
  /** Where it may be resting, and how many points there were by then: what it trembles there is no part of the way. */
  private rest = { x: 0, y: 0, count: 0 }
  private wait = 0
  private tick = 0
  private slop = 0
  private isHeld = false

  constructor(
    private readonly widget: Gtk.Widget,
    private readonly rested: () => void,
  ) {}

  /** The way until here, without the trembling at its end. Empty while no hand is down. */
  get way(): readonly HandPoint[] {
    return this.points.length > this.rest.count
      ? [...this.points.slice(0, this.rest.count), this.points[this.points.length - 1]]
      : this.points
  }

  /** `point` is the same place as `x` and `y`, in the picture. */
  begin(x: number, y: number, point: HandPoint, slop: number): void {
    this.stop()
    this.slop = slop
    this.points = [point]
    this.restAt(x, y)
  }

  /** Answers whether the hand counts as moved: one that is {@link hold held} has to get away first. */
  move(x: number, y: number, point: HandPoint): boolean {
    const isAway = Math.hypot(x - this.rest.x, y - this.rest.y) > this.slop
    if (this.isHeld) {
      if (isAway) this.isHeld = false
      return isAway
    }
    if (this.points.length === 0) return true
    this.points.push(point)
    if (isAway) this.restAt(x, y)
    return true
  }

  /** What it drew became something else: nothing moves until the hand goes on, and it is not asked again. */
  hold(): void {
    this.stop()
    this.isHeld = true
  }

  /** The hand is gone, or it draws no more. */
  stop(): void {
    this.endWait()
    this.points = []
    this.isHeld = false
  }

  private restAt(x: number, y: number): void {
    this.rest = { x, y, count: this.points.length }
    this.endWait()
    this.wait = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REST, () => {
      this.wait = 0
      // Where the app was busy meanwhile, GTK still has to tell how the hand moved: it does so before this.
      this.tick = this.widget.add_tick_callback(() => {
        this.tick = 0
        this.rested()
        return GLib.SOURCE_REMOVE
      })
      return GLib.SOURCE_REMOVE
    })
  }

  private endWait(): void {
    if (this.wait) GLib.source_remove(this.wait)
    if (this.tick) this.widget.remove_tick_callback(this.tick)
    this.wait = this.tick = 0
  }
}
