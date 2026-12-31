import type { Facing, SheetPoint, SheetPoints, SidePoints } from '../types/data/index.ts'
import { editedLike, type OnOverruled } from '../utils/json-edit.ts'
import type { FigurePoints, Point } from './figure-points.ts'

/** What of a figure somebody can put right. */
export const SET_POINTS = ['hand', 'head'] as const satisfies readonly (keyof SidePoints)[]
export type SetPoint = (typeof SET_POINTS)[number]

const OTHER_SIDE: Partial<Record<Facing, Facing>> = { left: 'right', right: 'left' }

/** The picture a guess was made of. */
export interface GuessedPicture {
  readonly facing: Facing
  /** In px of the sheet, as the points are. */
  readonly width: number
  /** It is drawn the other way round, so what was said of the other side holds for it. */
  readonly isMirrored?: boolean
}

/** `guess` with what somebody put right in `points`. The rest stays the guess. */
export function withSetPoints<T extends Pick<FigurePoints, SetPoint>>(
  guess: T,
  points: SheetPoints | null | undefined,
  { facing, width, isMirrored = false }: GuessedPicture,
): T {
  if (!points) return guess
  const other = isMirrored ? OTHER_SIDE[facing] : undefined
  const set = (which: SetPoint): Point => {
    const [own, mirror] = [points[facing]?.[which], other && points[other]?.[which]]
    if (isPoint(own)) return { x: width / 2 + own.x, y: own.y }
    return isPoint(mirror) ? { x: width / 2 - mirror.x, y: mirror.y } : guess[which]
  }
  return { ...guess, hand: set('hand'), head: set('head') }
}

/** The sheet may be from a file somebody wrote by hand: what is no place is as good as not there. */
const isPoint = (point: SheetPoint | undefined): point is SheetPoint =>
  Number.isFinite(point?.x) && Number.isFinite(point?.y)

/** `points` with `which` of that side at `at`; `null` takes it back to the guess. */
export function setPointIn(
  points: SheetPoints | undefined,
  facing: Facing,
  which: SetPoint,
  at: SheetPoint | null,
): SheetPoints | undefined {
  const { [which]: _before, ...others } = points?.[facing] ?? {}
  return withoutEmpty({ ...points, [facing]: at ? { ...others, [which]: at } : others })
}

/** `now` with what somebody changed between `from` and `to`, point by point: what others put right stays. */
export function editedPoints(
  now: SheetPoints | undefined,
  from: SheetPoints | undefined,
  to: SheetPoints | undefined,
  tell?: OnOverruled,
): SheetPoints | undefined {
  return withoutEmpty(editedLike(withAllSides(now), withAllSides(from), withAllSides(to), tell))
}

/** With a place for each side, or the last point that goes would take those of others with it. */
const withAllSides = (points: SheetPoints | undefined): SheetPoints => ({
  up: {},
  down: {},
  left: {},
  right: {},
  ...points,
})

function withoutEmpty(points: SheetPoints): SheetPoints | undefined {
  const sides = Object.entries(points).filter(([, side]) => side && Object.keys(side).length > 0)
  return sides.length > 0 ? Object.fromEntries(sides) : undefined
}
