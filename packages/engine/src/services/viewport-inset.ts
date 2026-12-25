import type { Point2 } from './tile-geometry.ts'

/**
 * Screen-space edges of the canvas that are covered by host chrome: the
 * phone's bottom sheet, and the bar along the top.
 *
 * An inset is NOT a canvas resize. Resizing the GL surface on every drag
 * frame costs a reallocation and a camera jump per frame; the canvas
 * keeps its size and the camera simply aims at the centre of the part
 * that is still visible.
 */
export interface ViewportInset {
  /** Px of canvas hidden along the bottom edge. */
  readonly bottom: number
  /** Px of canvas hidden along the top edge. */
  readonly top: number
}

export const EMPTY_VIEWPORT_INSET: ViewportInset = { bottom: 0, top: 0 }

/** Reject NaN / negative / non-finite insets at the boundary. */
export function normalizeViewportInset(inset: Partial<ViewportInset> | null | undefined): ViewportInset {
  const px = (value: number | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
  return { bottom: px(inset?.bottom), top: px(inset?.top) }
}

/**
 * Where the camera has to sit for `point` to land in the middle of the
 * UNCOVERED part of the canvas.
 *
 * Hiding `bottom` px along the lower edge moves the visible centre up by
 * half of that, so the camera moves DOWN in world space by the same
 * amount; `top` does the opposite. Divided by the zoom, because the inset
 * is measured in screen px and the camera lives in world units.
 */
export function insetCameraTarget(point: Point2, inset: ViewportInset, zoom: number): Point2 {
  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  return { x: point.x, y: point.y + (inset.bottom - inset.top) / (2 * scale) }
}

/**
 * Where the camera sits when a map opens at `point`: as near to it as it can
 * be while the uncovered part of the canvas shows no more beside the map than
 * it has to. A map that fits is in the middle, whole.
 */
export function openingTarget(
  point: Point2,
  map: { left?: number; top?: number; width: number; height: number },
  view: { zoom: number; resolution: { width: number; height: number }; inset: ViewportInset },
): Point2 {
  const { zoom, resolution, inset } = view
  const along = (at: number, start: number, length: number, roomPx: number): number => {
    const half = Math.max(0, roomPx) / zoom / 2
    if (length <= 2 * half) return start + length / 2
    return Math.min(Math.max(at, start + half), start + length - half)
  }
  const middle = {
    x: along(point.x, map.left ?? 0, map.width, resolution.width),
    y: along(point.y, map.top ?? 0, map.height, resolution.height - inset.top - inset.bottom),
  }
  return insetCameraTarget(middle, inset, zoom)
}

/** The part of the map one sees between the chrome, in world pixels. */
export function uncoveredView(view: {
  pos: Point2
  zoom: number
  resolution: { width: number; height: number }
  inset: ViewportInset
}): { left: number; top: number; width: number; height: number } {
  const { pos, zoom, resolution, inset } = view
  return {
    left: pos.x - resolution.width / 2 / zoom,
    top: pos.y + (inset.top - resolution.height / 2) / zoom,
    width: resolution.width / zoom,
    height: Math.max(0, resolution.height - inset.top - inset.bottom) / zoom,
  }
}

/**
 * How far to move the camera so that `box` is in `view`, and no further:
 * somebody who goes along the map tile by tile keeps their place. A side that
 * does not fit is in the middle.
 */
export function scrollAlong(
  box: { left: number; top: number; width: number; height: number },
  view: { left: number; top: number; width: number; height: number },
): Point2 {
  const along = (start: number, size: number, from: number, room: number): number => {
    if (size > room) return start + size / 2 - (from + room / 2)
    return Math.min(0, start - from) + Math.max(0, start + size - (from + room))
  }
  return {
    x: along(box.left, box.width, view.left, view.width),
    y: along(box.top, box.height, view.top, view.height),
  }
}

/**
 * Where to move the camera so that a box of `size` world units around
 * `point` is in the uncovered part, or `null` when it already is: a map
 * somebody is looking at does not move without a reason.
 */
export function uncoverTarget(
  point: Point2,
  size: { width: number; height: number },
  view: { pos: Point2; zoom: number; resolution: { width: number; height: number }; inset: ViewportInset },
): Point2 | null {
  const { pos, zoom, resolution, inset } = view
  const left = (point.x - size.width / 2 - pos.x) * zoom + resolution.width / 2
  const top = (point.y - size.height / 2 - pos.y) * zoom + resolution.height / 2
  const inside =
    left >= 0 &&
    left + size.width * zoom <= resolution.width &&
    top >= inset.top &&
    top + size.height * zoom <= resolution.height - inset.bottom
  return inside ? null : insetCameraTarget(point, inset, zoom)
}
