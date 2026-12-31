import type { Place } from './drawing.ts'
import type { Picture } from './picture.ts'
import { lineBetween, mirroredPlaces, sameColourAround } from './places.ts'

/** What is in the hand of whoever draws. */
export enum DrawingTool {
  Pencil = 'pencil',
  Eraser = 'eraser',
  Fill = 'fill',
  Pick = 'pick',
  /** A line, a box, a circle: from where the hand came down to where it is, see `shapePlaces`. */
  Shape = 'shape',
  /** A frame around a part of the picture, which can be moved then, see `PartInHand`. */
  Select = 'select',
}

/** From where to where the hand moved since the last look; both the same where it came down. */
export interface HandMove {
  readonly from: Place
  readonly to: Place
}

/**
 * The places `tool` reaches with this move. With `isMirrored` the other half gets
 * the same: a fill starts there once more, so it never runs over what is drawn there.
 */
export function placesReached(
  tool: DrawingTool,
  picture: Picture,
  { from, to }: HandMove,
  isMirrored: boolean,
): readonly Place[] {
  if (tool === DrawingTool.Pick || tool === DrawingTool.Shape || tool === DrawingTool.Select) return []
  const reach = (start: Place, end: Place) =>
    tool === DrawingTool.Fill ? sameColourAround(picture, start) : lineBetween(start, end)
  if (!isMirrored) return reach(from, to)
  const [start, end] = mirroredPlaces([from, to], picture)
  return [...reach(from, to), ...reach(start, end)]
}
