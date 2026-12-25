/** A box around a point, in world pixels: what a hero stands on. */
export interface FootBox {
  readonly x: number
  readonly y: number
  readonly halfX: number
  readonly halfY: number
}

/** One of the four ways; the other axis is 0. */
export interface Heading {
  readonly x: number
  readonly y: number
}

/** So much ahead has to be free, or something is in the way. */
const NEXT_PX = 1
/** How finely the way round is looked for. */
const GRAIN_PX = 0.5
/** Half the width of the line ahead of the middle. */
const LINE_PX = 0.1

/**
 * How far to the side a hero who is held against a corner has to go to get
 * past it, in pixels along the other axis; 0 = go on as before.
 *
 * Only for who hangs with less than half of their feet: the way ahead of the
 * middle has to be free. So the feet stay in the row or column they are in and
 * never come to a door, a hidden spot or water beside it, and nobody who is
 * held against a wall is led round it.
 */
export function wayRoundCorner(feet: FootBox, heading: Heading, isFree: (box: FootBox) => boolean): number {
  const [halfAhead, halfAside] = heading.x ? [feet.halfX, feet.halfY] : [feet.halfY, feet.halfX]
  const at = (ahead: number, aside: number, box = feet) => ({
    ...box,
    x: feet.x + (heading.x ? heading.x * ahead : aside),
    y: feet.y + (heading.y ? heading.y * ahead : aside),
  })
  if (isFree(at(NEXT_PX, 0))) return 0
  // As deep as the feet are, so that they have room there.
  const depth = 2 * halfAhead
  const line = heading.x ? { ...feet, halfY: LINE_PX } : { ...feet, halfX: LINE_PX }
  if (!isFree(at(depth, 0, line))) return 0
  const open = [-1, 1]
  for (let aside = GRAIN_PX; aside <= halfAside + GRAIN_PX && open.length > 0; aside += GRAIN_PX) {
    for (const side of [...open]) {
      if (!isFree(at(0, side * aside))) open.splice(open.indexOf(side), 1)
      else if (isFree(at(depth, side * aside))) return side * aside
    }
  }
  return 0
}
