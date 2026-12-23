import { letterbox, pixelScale } from '../utils/pixel-scale.ts'
import type { Extent } from '../utils/play-camera.ts'
import type { UiRect } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

/** Smallest size of a UI pixel people can still read the font at, in CSS pixels. */
const READABLE_UI_PIXEL = 2 / 3
/** The least room, in UI pixels, in which the text box still works. */
const LEAST_UI = { width: 160, height: 90 }

export interface PictureRequest {
  /** The drawing surface in device pixels. */
  readonly viewport: Extent
  /** What the device and the host cover at each edge, in device pixels. */
  readonly inset?: Partial<UiInset>
  /** The picture in game pixels. */
  readonly size: Extent
  /** Device pixels per CSS pixel. */
  readonly ratio?: number
}

/** Where a fixed picture goes, in whole device pixels. */
export interface PictureLayout extends UiRect {
  /** Device pixels per game pixel, a whole number. */
  readonly k: number
  /** Device pixels per UI pixel, a whole number. */
  readonly uiK: number
  /** The safe area under the picture, free for on-screen controls. */
  readonly below: UiRect
}

/**
 * The largest whole scale at which `size` fits the safe area, and the place of
 * the picture in it: the middle, or the top on a surface taller than wide,
 * where the thumbs then have the space under it.
 *
 * A safe area too small for scale 1 shows the middle part of the picture at
 * scale 1: fewer tiles, never a blurred one.
 */
export function pictureLayout({ viewport, inset = {}, size, ratio = 1 }: PictureRequest): PictureLayout {
  const safe = safeRect(viewport, inset)
  const k = pixelScale({ viewport: safe, content: size })
  const width = Math.min(size.width * k, safe.width)
  const height = Math.min(size.height * k, safe.height)
  const border = letterbox(safe, { width, height })
  const x = safe.x + border.left
  const y = safe.y + (viewport.height > viewport.width ? 0 : border.top)
  const end = y + height
  return {
    x,
    y,
    width,
    height,
    k,
    uiK: pictureUiScale({ width, height }, k, ratio),
    below: { x: safe.x, y: end, width: safe.width, height: safe.y + safe.height - end },
  }
}

/**
 * Text is as coarse as the picture, so a line breaks at the same word on every
 * screen. A picture shown so small that nobody could read that gets the next
 * coarser scale, as far as the text box still fits.
 */
function pictureUiScale(picture: Extent, k: number, ratio: number): number {
  const readable = Math.ceil(READABLE_UI_PIXEL * ratio)
  return Math.max(k, Math.min(readable, pixelScale({ viewport: picture, content: LEAST_UI })))
}

/** Whole device pixels no edge covers; all of the surface when they cover everything. */
function safeRect(viewport: Extent, inset: Partial<UiInset>): UiRect {
  const x = Math.ceil(inset.left ?? 0)
  const y = Math.ceil(inset.top ?? 0)
  const width = Math.floor(viewport.width - (inset.right ?? 0)) - x
  const height = Math.floor(viewport.height - (inset.bottom ?? 0)) - y
  return width > 0 && height > 0 ? { x, y, width, height } : { x: 0, y: 0, ...viewport }
}
