/**
 * The view goes along with what somebody drags to its edge: how fast, and how
 * far. All of it is counted in pixels of the screen, so it is the same in every
 * zoom and with few frames a second.
 */

import type { PixelRect } from './map-bounds.ts'
import type { Point2 } from './tile-geometry.ts'
import type { UiRect } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

/** So near to the edge the view begins to move. A thumb is about as wide. */
export const EDGE_ZONE_PX = 56
/** In pixels a second, at the edge and beyond it. */
export const TOP_SPEED_PX = 720
const SLOWEST_PX = 60
/** No more than this share of a low window on each side, or there is no place left to rest. */
const MOST_OF_ROOM = 1 / 4
/** What was taken near the edge has to go so much nearer first. */
const SLACK_PX = 8
/** A frame that took longer counts as one of this length. */
const LONGEST_FRAME_MS = 50

/** The part of the canvas the app does not draw over. */
export interface Room {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** What the bars `covered` at the top and the bottom leave free, and an open sheet. */
export function freeRoom(
  { width, height }: { readonly width: number; readonly height: number },
  inset: UiInset,
  covered: readonly UiRect[],
): Room {
  const isAtTop = (bar: UiRect) => bar.y + bar.height / 2 < height / 2
  return {
    left: inset.left,
    top: Math.max(inset.top, ...covered.filter(isAtTop).map((bar) => bar.y + bar.height)),
    right: width - inset.right,
    bottom: Math.min(height - inset.bottom, ...covered.filter((bar) => !isAtTop(bar)).map(({ y }) => y)),
  }
}

type Side = keyof Room

const SIDES: readonly Side[] = ['left', 'top', 'right', 'bottom']

const distances = ({ x, y }: Point2, room: Room): Record<Side, number> => ({
  left: x - room.left,
  top: y - room.top,
  right: room.right - x,
  bottom: room.bottom - y,
})

/** The zones along the edges for one drag: one in which it began is smaller, until the pointer has left it. */
export class EdgeZones {
  /** How wide each is now; nothing said means all of it. */
  private readonly smaller: Partial<Record<Side, number>> = {}

  constructor(start: Point2, room: Room) {
    const from = distances(start, room)
    for (const side of SIDES) {
      if (from[side] < zoneOf(side, room)) this.smaller[side] = Math.max(0, from[side] - SLACK_PX)
    }
  }

  /** How fast the view goes with the pointer there, right and down above 0. */
  speed(at: Point2, room: Room): Point2 {
    const to = distances(at, room)
    const towards = (side: Side): number => {
      const whole = zoneOf(side, room)
      if (to[side] >= whole) delete this.smaller[side]
      const zone = this.smaller[side] ?? whole
      if (to[side] >= zone) return 0
      // By the whole zone, or one that is smaller would begin at full speed.
      const depth = whole > 0 ? Math.min(1, (zone - to[side]) / whole) : 1
      return SLOWEST_PX + (TOP_SPEED_PX - SLOWEST_PX) * depth ** 2
    }
    const [left, top, right, bottom] = SIDES.map(towards)
    return { x: right - left, y: bottom - top }
  }
}

function zoneOf(side: Side, { left, top, right, bottom }: Room): number {
  const length = side === 'left' || side === 'right' ? right - left : bottom - top
  return Math.max(0, Math.min(EDGE_ZONE_PX, length * MOST_OF_ROOM))
}

/** How far the view goes in one frame, in pixels of the map: no further than the map. `seen` is what one sees of it. */
export function scrollBy(speed: Point2, elapsedMs: number, zoom: number, map: PixelRect, seen: PixelRect): Point2 {
  const time = Math.min(elapsedMs, LONGEST_FRAME_MS) / 1000
  const along = (pxPerSecond: number, before: number, after: number): number => {
    const way = (pxPerSecond * time) / zoom
    return way > 0 ? Math.min(way, Math.max(0, after)) : -Math.min(-way, Math.max(0, before))
  }
  const beyond = { x: map.left + map.width - seen.left - seen.width, y: map.top + map.height - seen.top - seen.height }
  return {
    x: along(speed.x, seen.left - map.left, beyond.x) || 0,
    y: along(speed.y, seen.top - map.top, beyond.y) || 0,
  }
}
