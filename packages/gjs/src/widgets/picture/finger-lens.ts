import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import type Gtk from '@girs/gtk-4.0'
import type { Colour } from '@pixelrpg/drawing'

import { colour, DARK_RIM, frame, LIGHT_RIM, rect } from './canvas-paint.ts'
import { type CanvasView, LENS_RING, LENS_SIZE, type Lens } from './pixel-canvas.geometry.ts'

/** Milliseconds a finger is down before the lens comes: a dot that is only tapped needs none, and would make it flicker. */
const LENS_AFTER = 120
/** A finger that stays where it came down takes the colour that was there: a ring of it closes between these two. */
const HOLD_FROM = 400
const HOLD_UNTIL = 1000
/** So far a finger trembles that means to stay. */
const HOLD_SLOP = 12
/** The ring of somebody who wants nothing to move closes in so many steps. */
const STEPS = 3

/** Past the edge of the picture. */
const BESIDE = colour('#9a9aa6')
const SHADOW = colour('rgba(0,0,0,0.35)')
const OPEN_RING = colour('rgba(255,255,255,0.7)')

/** What the lens asks of the canvas it lies on. */
export interface LensCanvas {
  lensFor(x: number, y: number): Lens
  drawPicture(snapshot: Gtk.Snapshot, view: CanvasView): void
  /** The finger stayed on this point: it wants the colour, and no dot. */
  takeColour(x: number, y: number): void
}

interface Hold {
  readonly colour: Colour
  readonly x: number
  readonly y: number
  readonly since: number
}

/**
 * Shows above a finger what the finger hides. When it stays where it came down on
 * something drawn, a ring in that colour closes around the lens, and then the colour is
 * taken. One sees it coming: whoever only presses slowly lifts the finger, and the dot stays.
 */
export class FingerLens {
  private lens: Lens | null = null
  private wait = 0
  private tick = 0
  private point: readonly [number, number] = [0, 0]
  private hold: Hold | null = null
  /** Whether the finger hides what it draws; else the lens comes for the ring alone. */
  private isNeeded = true
  /** How far the ring is closed, 0 to 1. */
  private closed = 0

  constructor(
    private readonly widget: Gtk.Widget,
    private readonly canvas: LensCanvas,
  ) {}

  get isShown(): boolean {
    return this.lens !== null
  }

  /** A finger came down; `below` is the colour it takes by staying, `null` for none. */
  begin(x: number, y: number, below: Colour | null, isNeeded = true): void {
    this.drop()
    if (!below && !isNeeded) return
    this.point = [x, y]
    this.isNeeded = isNeeded
    this.wait = GLib.timeout_add(GLib.PRIORITY_DEFAULT, isNeeded ? LENS_AFTER : HOLD_FROM, () => {
      this.wait = 0
      this.show()
      return GLib.SOURCE_REMOVE
    })
    if (!below) return
    this.hold = { colour: below, x, y, since: now() }
    this.tick = this.widget.add_tick_callback(() => this.closeRing())
  }

  move(x: number, y: number): void {
    this.point = [x, y]
    if (this.hold && Math.hypot(x - this.hold.x, y - this.hold.y) > HOLD_SLOP) {
      if (this.isNeeded) this.dropHold()
      else this.drop()
    }
    if (this.lens) this.show()
  }

  /** The finger is gone, or it draws no more. */
  drop(): void {
    if (this.wait) GLib.source_remove(this.wait)
    this.wait = 0
    this.lens = null
    this.dropHold()
    this.widget.queue_draw()
  }

  private show(): void {
    this.lens = this.canvas.lensFor(...this.point)
    this.widget.queue_draw()
  }

  private closeRing(): boolean {
    const { hold } = this
    if (!hold) return GLib.SOURCE_REMOVE
    const share = Math.max(0, Math.min(1, (now() - hold.since - HOLD_FROM) / (HOLD_UNTIL - HOLD_FROM)))
    const isStill = !this.widget.get_settings().gtk_enable_animations
    const closed = isStill ? Math.floor(share * STEPS) / STEPS : share
    if (closed !== this.closed) this.widget.queue_draw()
    this.closed = closed
    if (share < 1) return GLib.SOURCE_CONTINUE
    // The lens stays, with the ring closed, until the finger goes.
    this.tick = 0
    this.canvas.takeColour(hold.x, hold.y)
    return GLib.SOURCE_REMOVE
  }

  private dropHold(): void {
    if (this.tick) this.widget.remove_tick_callback(this.tick)
    this.tick = 0
    this.hold = null
    this.closed = 0
  }

  snapshot(snapshot: Gtk.Snapshot): void {
    if (!this.lens) return
    const { x, y, view } = this.lens
    const area = rect(x, y, LENS_SIZE, LENS_SIZE)
    const round = circle(area)
    snapshot.append_outset_shadow(round, SHADOW, 0, 2, 2, 8)
    if (this.hold && this.closed > 0) this.drawRing(snapshot, area, colour(this.hold.colour))
    snapshot.push_rounded_clip(round)
    snapshot.append_color(BESIDE, area)
    this.canvas.drawPicture(snapshot, view)
    const middle = (LENS_SIZE - view.zoom) / 2
    frame(snapshot, rect(x + middle - 2, y + middle - 2, view.zoom + 4, view.zoom + 4), DARK_RIM, 3)
    frame(snapshot, rect(x + middle - 1, y + middle - 1, view.zoom + 2, view.zoom + 2), LIGHT_RIM, 2)
    snapshot.pop()
    outline(snapshot, round, LIGHT_RIM, 3)
    outline(snapshot, circle(rect(x - 1, y - 1, LENS_SIZE + 2, LENS_SIZE + 2)), DARK_RIM, 1)
  }

  private drawRing(snapshot: Gtk.Snapshot, lens: Graphene.Rect, taken: Gdk.RGBA): void {
    const size = LENS_SIZE + 2 * LENS_RING
    const area = rect(lens.get_x() - LENS_RING, lens.get_y() - LENS_RING, size, size)
    const stop = (offset: number, color: Gdk.RGBA) => new Gsk.ColorStop({ offset, color })
    const stops = [stop(0, taken), stop(this.closed, taken), stop(this.closed, OPEN_RING), stop(1, OPEN_RING)]
    snapshot.push_rounded_clip(circle(area))
    snapshot.append_conic_gradient(area, area.get_center(), 0, stops)
    snapshot.pop()
    outline(snapshot, circle(area), DARK_RIM, 1)
  }
}

const now = () => GLib.get_monotonic_time() / 1000

function circle(area: Graphene.Rect): Gsk.RoundedRect {
  const round = new Gsk.RoundedRect()
  round.init_from_rect(area, area.get_width() / 2)
  return round
}

function outline(snapshot: Gtk.Snapshot, round: Gsk.RoundedRect, line: Gdk.RGBA, width: number): void {
  snapshot.append_border(round, [width, width, width, width], [line, line, line, line])
}
