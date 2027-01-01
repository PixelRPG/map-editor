import type { Area, Size } from '@pixelrpg/drawing'

import { type CanvasView, FINGERTIP } from './pixel-canvas.geometry.ts'

export const BUTTON_SPACE = 4
/** Two buttons, one behind the other. */
const LONG = 2 * FINGERTIP + BUTTON_SPACE
/** Between the frame and the buttons, so that its line is seen. */
const GAP = 5
/** Buttons farther from their frame than this would not seem to belong to it. */
const NEAR = LONG

/** Where the buttons of a frame stand on the canvas. */
export interface Spot {
  readonly x: number
  readonly y: number
  /** One below the other, on the left or the right of the frame. */
  readonly isColumn: boolean
}

interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** The four sides of `box`, each with the room it leaves, and where the buttons would begin there. */
const stripsOf = (box: Box, room: Size) => [
  { isColumn: true, free: room.width - box.right, at: box.right + GAP },
  { isColumn: true, free: box.left, at: box.left - GAP - FINGERTIP },
  { isColumn: false, free: room.height - box.bottom, at: box.bottom + GAP },
  { isColumn: false, free: box.top, at: box.top - GAP - FINGERTIP },
]

/**
 * Outside of the frame; `null` when no side has enough room. Beside the whole
 * picture where its edge is near, so that nothing of it is covered, else on the
 * side of the frame with most room.
 */
export function spotBeside(frame: Area, view: CanvasView, picture: Size, room: Size): Spot | null {
  const box = boxOf(frame, view)
  const strips = stripsOf(box, room)
  const offPicture = stripsOf(boxOf({ row: 0, column: 0, width: picture.width, height: picture.height }, view), room)
    .map((strip, side) => ({ ...strip, away: strips[side].free - strip.free }))
    .filter(({ free, away }) => free >= GAP + FINGERTIP && away <= NEAR)
    .sort((one, other) => one.away - other.away)
  const best = offPicture[0] ?? strips.reduce((one, other) => (other.free > one.free ? other : one))
  if (best.free < GAP + FINGERTIP) return null
  const along = (from: number, to: number, space: number) =>
    Math.round(Math.max(0, Math.min(space - LONG, (from + to - LONG) / 2)))
  // A frame that is far out of sight has its buttons at the edge.
  const across = (at: number, space: number) => Math.round(Math.max(0, Math.min(space - FINGERTIP, at)))
  return best.isColumn
    ? { x: across(best.at, room.width), y: along(box.top, box.bottom, room.height), isColumn: true }
    : { x: along(box.left, box.right, room.width), y: across(best.at, room.height), isColumn: false }
}

/** `view` moved, and if that is not enough farther away, just so far that the buttons have a place beside the frame. */
export function viewWithSpot(frame: Area, view: CanvasView, picture: Size, room: Size): CanvasView {
  for (let zoom = view.zoom; zoom > 0; zoom = Math.ceil(zoom) - 1) {
    const nearer = zoom === view.zoom ? view : centred(zoom, picture, room)
    if (spotBeside(frame, nearer, picture, room)) return nearer
    const box = boxOf(frame, nearer)
    const need = GAP + FINGERTIP
    const [left, right] = [box.right + need - room.width, box.left - need]
    const [up, down] = [box.bottom + need - room.height, box.top - need]
    // Each is so far the picture moves; none pushes the other side of the frame out.
    const moves = [
      { x: 0, y: -up, isPossible: box.top - up >= 0 },
      { x: 0, y: -down, isPossible: box.bottom - down <= room.height },
      { x: -left, y: 0, isPossible: box.left - left >= 0 },
      { x: -right, y: 0, isPossible: box.right - right <= room.width },
    ].filter(({ isPossible }) => isPossible)
    if (moves.length === 0) continue
    const { x, y } = moves.reduce((one, other) => (length(other) < length(one) ? other : one))
    return { zoom, x: nearer.x + x, y: nearer.y + y }
  }
  return view
}

const length = ({ x, y }: { readonly x: number; readonly y: number }) => Math.abs(x) + Math.abs(y)

function centred(zoom: number, picture: Size, room: Size): CanvasView {
  const middle = (length: number, space: number) => Math.floor((space - length * zoom) / 2)
  return { zoom, x: middle(picture.width, room.width), y: middle(picture.height, room.height) }
}

function boxOf({ row, column, width, height }: Area, { zoom, x, y }: CanvasView): Box {
  const [left, top] = [x + column * zoom, y + row * zoom]
  return { left, top, right: left + width * zoom, bottom: top + height * zoom }
}
