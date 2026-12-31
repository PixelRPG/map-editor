import type { Place, Size } from '@pixelrpg/drawing'

/** How a picture lies on the canvas: widget pixels for one of its pixels, and where its corner is. */
export interface CanvasView {
  readonly zoom: number
  readonly x: number
  readonly y: number
}

/** What stays free around a picture that is seen whole. */
export const CANVAS_EDGE = 10
/** A pixel is never larger than this: there is nothing more to be seen. */
export const MAX_PIXEL = 64

/** The whole picture in the middle of `room`, as large as it gets with whole pixels. */
export function wholeView(picture: Size, room: Size): CanvasView {
  const fits = Math.min(
    (room.width - 2 * CANVAS_EDGE) / picture.width,
    (room.height - 2 * CANVAS_EDGE) / picture.height,
  )
  return inTheMiddle(Math.max(1, Math.min(MAX_PIXEL, Math.floor(fits))), picture, room)
}

/** The pixel under a point; it may lie outside of the picture. */
export function placeAt({ zoom, x, y }: CanvasView, pointX: number, pointY: number): Place {
  return { row: Math.floor((pointY - y) / zoom), column: Math.floor((pointX - x) / zoom) }
}

/** `view` at another zoom, with what lies under the point staying there. */
export function zoomedAbout(view: CanvasView, zoom: number, pointX: number, pointY: number): CanvasView {
  const share = zoom / view.zoom
  return { zoom, x: pointX - (pointX - view.x) * share, y: pointY - (pointY - view.y) * share }
}

export function movedBy(view: CanvasView, dx: number, dy: number): CanvasView {
  return { ...view, x: view.x + dx, y: view.y + dy }
}

/** No side of the picture comes further in than its edge; one that has room enough lies in the middle. */
export function heldInside({ zoom, x, y }: CanvasView, picture: Size, room: Size): CanvasView {
  const held = (at: number, length: number, space: number) =>
    length + 2 * CANVAS_EDGE <= space
      ? Math.floor((space - length) / 2)
      : Math.min(CANVAS_EDGE, Math.max(space - CANVAS_EDGE - length, at))
  return {
    zoom,
    x: held(x, picture.width * zoom, room.width),
    y: held(y, picture.height * zoom, room.height),
  }
}

/** `view` moved just so far that `place` is seen, for whoever goes there by keys. */
export function withPlaceInView(view: CanvasView, { row, column }: Place, room: Size): CanvasView {
  const shift = (at: number, space: number) =>
    at < CANVAS_EDGE ? CANVAS_EDGE - at : Math.min(0, space - CANVAS_EDGE - (at + view.zoom))
  return movedBy(view, shift(view.x + column * view.zoom, room.width), shift(view.y + row * view.zoom, room.height))
}

/** About as much of the canvas as a fingertip hides; a pixel as large as this is seen beside it. */
export const FINGERTIP = 44
/** So many pixels the lens shows each way, the one under the finger in the middle. */
const LENS_PIXELS = 5
const LENS_PIXEL = 24
export const LENS_SIZE = LENS_PIXELS * LENS_PIXEL
/** Room around it for the ring in the colour that is taken. */
export const LENS_RING = 8
/** From the middle of the fingertip to the edge of the lens. */
const LENS_GAP = 40

export interface Lens {
  /** Its upper left corner on the canvas. */
  readonly x: number
  readonly y: number
  /** How the picture lies on the canvas for what is seen in it. */
  readonly view: CanvasView
}

/**
 * Where to show what the finger at this point hides: above it, for the hand is below.
 * With no room there beside it, on the left first, as most draw with the right hand.
 */
export function lensFor(place: Place, pointX: number, pointY: number, room: Size): Lens {
  const held = (at: number, space: number) =>
    Math.round(Math.max(LENS_RING, Math.min(space - LENS_SIZE - LENS_RING, at)))
  const above = pointY - LENS_GAP - LENS_SIZE
  const left = pointX - LENS_GAP - LENS_SIZE
  // It may come nearer than the gap, as long as the fingertip hides none of it.
  const isRoomLeft = left + LENS_GAP - FINGERTIP / 2 >= LENS_RING
  const beside = isRoomLeft ? left : pointX + LENS_GAP
  const x = held(above >= LENS_RING ? pointX - LENS_SIZE / 2 : beside, room.width)
  const y = held(above, room.height)
  const before = Math.floor(LENS_PIXELS / 2)
  return {
    x,
    y,
    view: { zoom: LENS_PIXEL, x: x - (place.column - before) * LENS_PIXEL, y: y - (place.row - before) * LENS_PIXEL },
  }
}

function inTheMiddle(zoom: number, picture: Size, room: Size): CanvasView {
  return heldInside({ zoom, x: 0, y: 0 }, picture, room)
}
