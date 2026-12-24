import type { UiViewport } from '../utils/pixel-scale.ts'
import type { Extent } from '../utils/play-camera.ts'
import type { UiInset } from './ui-inset.ts'

/**
 * Where a piece of in-game UI goes on the screen. Pure, and in UI pixels
 * (one UI pixel is `k` whole device pixels), so what it places never lands
 * between two of them.
 */

export type UiAnchor =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right'

export interface UiRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface UiOffset {
  readonly x: number
  readonly y: number
}

/** The part of a drawing surface UI may use, and where its UI pixel grid starts. */
export interface UiSafeArea {
  /** UI pixels. */
  readonly safe: UiRect
  /** Device pixels: a UI coordinate `u` is at `origin + u * k`. */
  readonly originX: number
  readonly originY: number
}

/**
 * The safe area of a `viewport` of device pixels with `inset` (device pixels
 * too) taken off its edges. A surface is rarely a whole number of UI pixels:
 * the rest is split left and right, and goes above the grid, so what hangs
 * from the bottom edge stays flush with it.
 */
export function uiSafeArea(viewport: UiViewport, k: number, inset: Partial<UiInset> = {}): UiSafeArea {
  const originX = Math.floor((viewport.width % k) / 2)
  const originY = viewport.height % k
  const columns = Math.floor(viewport.width / k)
  const rows = Math.floor(viewport.height / k)
  const x = Math.max(0, Math.ceil(((inset.left ?? 0) - originX) / k))
  const y = Math.max(0, Math.ceil(((inset.top ?? 0) - originY) / k))
  const right = Math.min(columns, Math.floor((viewport.width - (inset.right ?? 0) - originX) / k))
  const bottom = Math.min(rows, Math.floor((viewport.height - (inset.bottom ?? 0) - originY) / k))
  return {
    safe: { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) },
    originX: (viewport.x ?? 0) + originX,
    originY: (viewport.y ?? 0) + originY,
  }
}

/** `rect` in other units: CSS pixels times the ratio are device pixels. */
export function scaleRect({ x, y, width, height }: UiRect, by: number): UiRect {
  return { x: x * by, y: y * by, width: width * by, height: height * by }
}

/** A rectangle of CSS pixels (`ratio` device pixels each) in UI pixels, rounded outwards. */
export function toUiRect(rect: UiRect, { originX, originY }: UiSafeArea, k: number, ratio: number): UiRect {
  const x = Math.floor((rect.x * ratio - originX) / k)
  const y = Math.floor((rect.y * ratio - originY) / k)
  const right = Math.ceil(((rect.x + rect.width) * ratio - originX) / k)
  const bottom = Math.ceil(((rect.y + rect.height) * ratio - originY) / k)
  return { x, y, width: right - x, height: bottom - y }
}

/**
 * The rectangle for something `size` large hung on `anchor`. `offset` points
 * inwards from an anchored edge; on a centred axis it shifts right / down.
 *
 * The result lies inside `safe` on whole UI pixels, cut down where `size`
 * is larger than the safe area. It keeps off every `reserved` rectangle by
 * moving as little as it can; where no free spot exists it stays put.
 */
export function placeUi(
  anchor: UiAnchor,
  size: Extent,
  offset: UiOffset,
  safe: UiRect,
  reserved: readonly UiRect[] = [],
): UiRect {
  const left = Math.ceil(safe.x)
  const top = Math.ceil(safe.y)
  const right = Math.max(left, Math.floor(safe.x + safe.width))
  const bottom = Math.max(top, Math.floor(safe.y + safe.height))
  const width = Math.min(right - left, Math.max(0, Math.ceil(size.width)))
  const height = Math.min(bottom - top, Math.max(0, Math.ceil(size.height)))
  const horizontal = anchor.endsWith('left') ? 'start' : anchor.endsWith('right') ? 'end' : 'middle'
  const vertical = anchor.startsWith('top') ? 'start' : anchor.startsWith('bottom') ? 'end' : 'middle'
  const along = (side: typeof horizontal, from: number, to: number, length: number, shift: number): number => {
    const at =
      side === 'start' ? from + shift : side === 'end' ? to - length - shift : from + (to - from - length) / 2 + shift
    return Math.min(to - length, Math.max(from, Math.floor(at)))
  }
  const wanted = {
    x: along(horizontal, left, right, width, offset.x),
    y: along(vertical, top, bottom, height, offset.y),
    width,
    height,
  }
  if (!reserved.some((other) => overlaps(wanted, other))) return wanted

  // The nearest free spot touches an edge of the safe area or of something reserved.
  const xs = [wanted.x, left, right - width]
  const ys = [wanted.y, top, bottom - height]
  for (const other of reserved) {
    xs.push(Math.floor(other.x) - width, Math.ceil(other.x + other.width))
    ys.push(Math.floor(other.y) - height, Math.ceil(other.y + other.height))
  }
  let best = wanted
  let bestDistance = Number.POSITIVE_INFINITY
  for (const x of xs) {
    for (const y of ys) {
      if (x < left || x + width > right || y < top || y + height > bottom) continue
      const spot = { x, y, width, height }
      const distance = (x - wanted.x) ** 2 + (y - wanted.y) ** 2
      if (distance < bestDistance && !reserved.some((other) => overlaps(spot, other))) {
        best = spot
        bestDistance = distance
      }
    }
  }
  return best
}

/** Whether two rectangles share ground; touching edges do not. */
export function overlaps(a: UiRect, b: UiRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}
