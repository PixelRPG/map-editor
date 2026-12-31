import { type PixelChange, withChange } from './change.ts'
import { checkSameSize } from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'
import { drawingOf, isClear, type Picture, pictureOf } from './picture.ts'
import { mirroredPicture } from './turns.ts'
import { type Way, walkingPicturesCut } from './walk.ts'

/** The sides a new figure is drawn from, and who stands in first for one nobody drew. Right is left in a mirror. */
export const DRAWN_WAYS = ['down', 'left', 'up'] as const satisfies readonly Way[]
export type DrawnWay = (typeof DRAWN_WAYS)[number]

/** What somebody drew of one side. */
export interface DrawnSide {
  /** The figure standing still, a clear picture while nothing is drawn. */
  readonly standing: Picture
  /** What they drew on each of the two steps by hand; `null` is a pixel they wiped. */
  readonly own?: readonly [PixelChange, PixelChange]
}

export type DrawnFigure = Readonly<Record<DrawnWay, DrawnSide>>

/** Standing, one foot, the other foot. */
export type SidePictures = readonly [Picture, Picture, Picture]

/**
 * One side as it is on the page. The steps are made anew from the standing
 * picture each time, and what somebody drew on them lies on top.
 */
export function sidePictures({ standing, own }: DrawnSide): SidePictures {
  const [first, second] = stepsOf(standing)
  return own ? [standing, withChange(first, own[0]), withChange(second, own[1])] : [standing, first, second]
}

/**
 * All twelve pictures of a figure, in the order they have on a sheet; `null` while
 * nothing is drawn. None of them is clear, or the figure would vanish when it turns:
 * a side nobody drew shows another one, the front if there is one, and a clear
 * picture the first of its side that is not.
 */
export function figurePictures(figure: DrawnFigure): Picture[] | null {
  for (const way of DRAWN_WAYS) checkSameSize(figure.down.standing, figure[way].standing)
  const drawn = DRAWN_WAYS.map((way) => withoutGaps(sidePictures(figure[way])))
  const standIn = drawn.find((side) => side !== null)
  if (!standIn) return null
  const [down, left, up] = drawn.map((side) => side ?? standIn)
  return [...up, ...down, ...left, ...left.map(mirroredPicture)]
}

function withoutGaps(side: SidePictures): readonly Picture[] | null {
  const seen = side.find((picture) => !isClear(picture))
  return seen ? side.map((picture) => (isClear(picture) ? seen : picture)) : null
}

/** The same as standing where no step can be made of it: a first dot, or more colours than there are letters. */
function stepsOf(standing: Picture): readonly [Picture, Picture] {
  try {
    // With only its feet as legs, a figure walks the same way from every side.
    const [, first, second] = walkingPicturesCut(drawingOf(standing), 'down')
    return [pictureOf(first), pictureOf(second)]
  } catch (error) {
    const isStanding = error instanceof DrawingError && STANDS_STILL.includes(error.problem)
    if (isStanding) return [standing, standing]
    throw error
  }
}

const STANDS_STILL: readonly DrawingProblem[] = [DrawingProblem.Walk, DrawingProblem.TooManyColours]
