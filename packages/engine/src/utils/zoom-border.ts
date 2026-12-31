/**
 * Zooming leads from the page with all maps into one of them, and out again.
 * Each page ends at a zoom of its own, its border; this is where the borders lie
 * and how the wheel, a pinch, the keys and the buttons get over one.
 */

import { EDITOR_CONSTANTS } from './constants.ts'
import { snapZoomToWholePixel, steppedZoom, WheelZoom, type ZoomRange } from './zoom.ts'

/** Whether the wheel, the keys and the buttons stop at a border first, so that a look closer does not open a page. */
export const WHEEL_STOPS_AT_BORDER = true

/** Whether one pinch goes over a border; else it ends there and the next one goes on. */
export const PINCH_GOES_THROUGH = true

/** A wheel that lay still for so long begins a new turn. */
const TURN_REST_MS = 250

/** How much further than the border the fingers go until they are over it. */
const PINCH_THROUGH = 1.25

/** How much of that the picture follows. */
const PINCH_GIVES = 1 / 3

/** No map is entered below this, and none is left above it. */
const BETWEEN = 2

/** Nearer than this no map is shown on the page with all of them. */
const NEAREST = 4

/** One press of a button below the own size of a map; beyond it is the next whole step. */
const STEP_FACTOR = 1.2

/** Zooms are products of factors, and these are the same. */
const SAME = 1e-6

/** Which way of zooming leads over the border: 1 is nearer, -1 is farther. */
export type ZoomWay = 1 | -1

/** What a movement came to: it is at the border now, or over it. */
export type AtBorder = 'reached' | 'through' | null

export interface BorderStep {
  readonly zoom: number
  readonly at: AtBorder
}

interface Size {
  readonly width: number
  readonly height: number
}

/** The zoom beyond which a map is entered: the first whole step at which it fills the page. */
export function borderInto(map: Size, page: Size): number {
  const fills = Math.max(page.width / map.width, page.height / map.height)
  return Math.min(NEAREST, Math.max(BETWEEN, Math.ceil(fills - SAME) || BETWEEN))
}

/** The zoom beyond which a map is left: all of it is seen, and never where it was entered. */
export function borderOutOf(map: Size, page: Size): number {
  const all = Math.min(page.width / map.width, page.height / map.height)
  if (!(all > 0) || !Number.isFinite(all)) return 1
  const step = all < 1 ? all : Math.min(BETWEEN, Math.floor(all + SAME))
  return Math.max(EDITOR_CONSTANTS.MIN_ZOOM, Math.min(step, borderInto(map, page) - 1))
}

/** Where a pinch that went over the border comes to rest on the other page. */
export function beyondBorder(border: number, way: ZoomWay): number {
  if (way > 0) return Math.ceil(border * PINCH_THROUGH - SAME)
  return border > 1 ? Math.max(1, Math.floor(border / PINCH_THROUGH)) : border / PINCH_THROUGH
}

/** Where the zoom of a map rests that one leaves by zooming out: on whole px, or with all of it in sight. */
export function restInside(zoom: number, border: number | null, range: ZoomRange): number {
  if (border === null) return snapZoomToWholePixel(zoom, range)
  if (zoom <= border) return border
  const whole = snapZoomToWholePixel(zoom, { min: border, max: range.max })
  return Math.abs(Math.log(zoom / border)) < Math.abs(Math.log(zoom / whole)) ? border : whole
}

const isAt = (zoom: number, border: number, way: ZoomWay): boolean => (zoom - border) * way >= -SAME

/** A wheel that stops at the border until it is turned anew, see {@link WheelZoom} for the way there. */
export class WheelToBorder {
  private readonly wheel: WheelZoom
  private last = Number.NEGATIVE_INFINITY
  /** The way in which the turn that is on has nothing more to say. */
  private spent = 0
  /** Parts of a notch against the border. */
  private pushed = 0
  /** Frames until the page is seen, see {@link swallow}. */
  private framesToCome = 0

  constructor(
    range: ZoomRange,
    private readonly way: ZoomWay,
  ) {
    this.wheel = new WheelZoom(range)
  }

  /** The zoom after `notches` more at `now` ms, in for a number above 0. `null` is no border at all. */
  turned(zoom: number, notches: number, border: number | null, now: number): BorderStep {
    if (this.framesToCome === 0 && (now < this.last || now - this.last >= TURN_REST_MS)) this.rest()
    this.last = now
    const way = Math.sign(notches)
    if (way === this.spent) return { zoom, at: null }
    if (way !== this.way || border === null) {
      this.rest()
      return { zoom: this.wheel.turned(zoom, notches), at: null }
    }
    if (isAt(zoom, border, this.way)) {
      this.pushed += Math.abs(notches)
      if (this.pushed < 1 - SAME) return { zoom, at: null }
      this.spent = way
      return { zoom, at: 'through' }
    }
    const next = this.wheel.turned(zoom, notches)
    if (!isAt(next, border, this.way)) return { zoom: next, at: null }
    if (WHEEL_STOPS_AT_BORDER) this.spent = way
    return { zoom: border, at: 'reached' }
  }

  /**
   * The turn that led to this page goes on, and is not meant for it. A slow computer takes longer
   * to bring the page up than a turn rests, so the rest counts from {@link arrived}.
   */
  swallow(way: ZoomWay): void {
    this.rest()
    this.spent = way
    this.framesToCome = 2
  }

  /** A frame of the page begins; with the second one the first is drawn. True while the page still comes up. */
  arrived(now: number): boolean {
    if (this.framesToCome === 0) return false
    this.framesToCome -= 1
    this.last = now
    return this.framesToCome > 0
  }

  private rest(): void {
    this.spent = 0
    this.pushed = 0
  }
}

/** One pinch, which pulls against the border and gets over it. */
export class PinchToBorder {
  private readonly mayGoOn: boolean

  constructor(
    private readonly begunAt: number,
    border: number | null,
    private readonly way: ZoomWay,
  ) {
    this.mayGoOn = PINCH_GOES_THROUGH || (border !== null && isAt(begunAt, border, way))
  }

  /** What to show while the fingers ask for `zoom`. */
  to(zoom: number, border: number | null): BorderStep {
    if (border === null) return { zoom, at: null }
    const { way } = this
    // Over another map one may already be nearer than its border.
    const from = way > 0 ? Math.max(border, this.begunAt) : Math.min(border, this.begunAt)
    const over = (zoom / from) ** way
    if (!(over > 1 + SAME)) return { zoom, at: null }
    const isThrough = this.mayGoOn && over >= PINCH_THROUGH
    const pulled = 1 + (Math.min(over, PINCH_THROUGH) - 1) * PINCH_GIVES
    return { zoom: from * pulled ** way, at: isThrough ? 'through' : 'reached' }
  }
}

/**
 * One press of a button or a key. A key that is still `held` from the step before
 * does not get over the border, only a new press does.
 */
export function stepToBorder(
  zoom: number,
  step: { readonly steps: number; readonly held: boolean },
  range: ZoomRange,
  border: number | null,
  way: ZoomWay,
): BorderStep {
  const next = steppedZoom(zoom, step.steps, STEP_FACTOR, range)
  if (border === null || Math.sign(step.steps) !== way) return { zoom: next, at: null }
  if (isAt(zoom, border, way)) return { zoom, at: step.held && WHEEL_STOPS_AT_BORDER ? null : 'through' }
  return isAt(next, border, way) ? { zoom: border, at: 'reached' } : { zoom: next, at: null }
}
