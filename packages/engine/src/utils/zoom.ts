/**
 * The zoom levels pixel art may be drawn at, and how to land on one.
 *
 * Lives in the engine rather than beside the GTK gesture that first
 * needed it: the pixel grid is a property of the tiles, not of the
 * input device. A run picks its opening zoom from these levels
 * (`play-camera.ts`), a pinch springs to one when the fingers leave
 * (`pinch-zoom.ts` in `@pixelrpg/gjs`), and a second copy of the
 * arithmetic in either place would be free to drift from the other.
 */

/** Zoom bounds a snap is allowed to land in. Mirrors `EDITOR_CONSTANTS`. */
export interface ZoomRange {
  readonly min: number
  readonly max: number
}

/**
 * The zoom levels at which a source pixel covers a whole number of
 * screen pixels: the integers, plus `1/n` for zooming out, where one
 * screen pixel covers `n` source pixels evenly.
 *
 * Anything between them resamples 16 px tiles onto a fractional grid,
 * which is what makes pinched pixel art shimmer and makes the one-pixel
 * tile seams appear and disappear along a row.
 */
export function wholePixelZoomLevels(range: ZoomRange): readonly number[] {
  const levels: number[] = []
  for (let divisor = Math.max(1, Math.ceil(1 / Math.max(range.min, Number.EPSILON))); divisor >= 2; divisor--) {
    const level = 1 / divisor
    if (level >= range.min && level <= range.max) levels.push(level)
  }
  for (let factor = 1; factor <= Math.floor(range.max); factor++) {
    if (factor >= range.min && factor <= range.max) levels.push(factor)
  }
  if (levels.length === 0) levels.push(clampZoom(1, range))
  return levels
}

/**
 * Spring a free-floating zoom to the nearest whole-pixel level.
 *
 * Nearest is measured in LOG space, not linear: 1.5 sits visually
 * halfway between 1 and 2, but linear distance would call it closer to
 * 2 (0.5 vs 0.5 — a tie that rounds up) and, worse, would treat 0.75 as
 * far nearer to 1 than to 0.5 even though it is one and a half times
 * either. Zoom is multiplicative, so the metric has to be too.
 */
export function snapZoomToWholePixel(zoom: number, range: ZoomRange): number {
  if (!Number.isFinite(zoom) || zoom <= 0) return clampZoom(1, range)
  const target = clampZoom(zoom, range)
  const levels = wholePixelZoomLevels(range)
  let best = levels[0] as number
  let bestDistance = Number.POSITIVE_INFINITY
  for (const level of levels) {
    const distance = Math.abs(Math.log(level) - Math.log(target))
    if (distance < bestDistance) {
      bestDistance = distance
      best = level
    }
  }
  return best
}

/** The largest zoom a map opens at: a tile of 16 pixels is 64 then, and a picture of a hero still a picture. */
const LARGEST_OPENING = 4
/** Screen pixels a map keeps free on each side, for the handles that make it larger. */
const OPENING_EDGE = 16

/**
 * The zoom a map opens at in `room`: the largest whole step at which all of it
 * is seen, 1 for one that is larger than the room.
 */
export function openingZoom(room: { width: number; height: number }, map: { width: number; height: number }): number {
  if (!(map.width > 0) || !(map.height > 0)) return 1
  const free = (length: number) => Math.max(0, length - 2 * OPENING_EDGE)
  const step = Math.floor(Math.min(free(room.width) / map.width, free(room.height) / map.height))
  return clampZoom(step, { min: 1, max: LARGEST_OPENING })
}

/**
 * One step nearer (`steps` 1) or farther (-1): `factor` times, and beyond the
 * own size of a map to the next whole one. No step passes the own size.
 */
export function steppedZoom(zoom: number, steps: number, factor: number, range: ZoomRange): number {
  let at = zoom
  for (let left = Math.abs(steps); left > 0; left -= 1) {
    if (steps > 0) at = at < 1 ? Math.min(1, at * factor) : Math.floor(at) + 1
    else at = at > 1 ? Math.ceil(at) - 1 : at / factor
  }
  return clampZoom(at, range)
}

/** One notch of the wheel. */
const WHEEL_FACTOR = 1.1

/** A touchpad scrolls by pixels, and this many are as far as one notch of a wheel. */
const NOTCH_PX = 30

/**
 * How far a wheel is turned zooms in and out alike wherever one looks at a map:
 * freely below its own size, where it stops, and by {@link steppedZoom} beyond it.
 */
export class WheelZoom {
  /** Parts of a notch that wait for the rest of it. */
  private rest = 0

  constructor(private readonly range: ZoomRange) {}

  /** The zoom after `notches` more, in for a number above 0. */
  turned(zoom: number, notches: number): number {
    const next = zoom * WHEEL_FACTOR ** notches
    if (zoom < 1 || next < 1) {
      this.rest = 0
      return clampZoom(zoom < 1 ? Math.min(1, next) : zoom > 1 ? 1 : next, this.range)
    }
    this.rest += notches
    const steps = Math.trunc(this.rest)
    this.rest -= steps
    return steps === 0 ? zoom : steppedZoom(zoom, steps, WHEEL_FACTOR, this.range)
  }
}

/** How many notches of a wheel so many px of a touchpad are. */
export const notchesOf = (px: number): number => px / NOTCH_PX

/** Hold a zoom inside its range. */
export function clampZoom(zoom: number, range: ZoomRange): number {
  return Math.min(range.max, Math.max(range.min, zoom))
}
