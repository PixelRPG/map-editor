import {
  type Facing,
  SET_POINTS,
  type SetPoint,
  type SheetPoint,
  type SheetPoints,
  type SpriteSetData,
  sameJsonValue,
  setPointIn,
} from '@pixelrpg/engine'

import type { FigureProblem, FigureStore } from './figure-pictures.ts'

/** Some of the places of a figure, by its sides, and nothing about the others. `null` gives one back to the game, which guesses. */
export type NamedPoints = Readonly<Partial<Record<Facing, Readonly<Partial<Record<SetPoint, SheetPoint | null>>>>>>

/** What was put right, as an assistant does it: what the places it named were before, and what they are since. */
export interface PointsStep {
  readonly spriteSetId: string
  readonly points: { readonly before: NamedPoints; readonly after: NamedPoints }
}

export const isPointsStep = (step: object): step is PointsStep => 'points' in step

const SIDES: readonly string[] = ['up', 'down', 'left', 'right'] satisfies Facing[]

/** Each place that is named, one by one. */
export const placesIn = (points: NamedPoints): { facing: Facing; which: SetPoint; at: SheetPoint | null }[] =>
  Object.entries(points).flatMap(([facing, side]) =>
    Object.entries(side ?? {}).map(([which, at]) => ({ facing: facing as Facing, which: which as SetPoint, at })),
  )

/** What `points` say of the places that `named` names. */
export function pointsAt(points: SheetPoints | undefined, named: NamedPoints): NamedPoints {
  const now = new Map<Facing, Partial<Record<SetPoint, SheetPoint | null>>>()
  for (const { facing, which } of placesIn(named)) {
    now.set(facing, { ...now.get(facing), [which]: points?.[facing]?.[which] ?? null })
  }
  return Object.fromEntries(now)
}

/** `points` with what `named` says, and all the others as they are. */
export const withNamed = (points: SheetPoints | undefined, named: NamedPoints): SheetPoints | undefined =>
  placesIn(named).reduce((all, { facing, which, at }) => setPointIn(all, facing, which, at), points)

const figureOf = (store: FigureStore, id: string): SpriteSetData | null => {
  const data = store.resource?.spriteSets.get(id)?.data
  return data?.kind === 'character' ? data : null
}

/** Puts the named places of a figure right, and leaves the others to whoever set them. */
export function setFigurePoints(store: FigureStore, id: string, named: NamedPoints): PointsStep | FigureProblem {
  const sheet = figureOf(store, id)
  if (!sheet) return { kind: 'no-figure' }
  const { spriteWidth, spriteHeight } = sheet
  const isInside = ({ x, y }: SheetPoint) => Math.abs(x) <= spriteWidth / 2 && y >= 0 && y <= spriteHeight
  const places = placesIn(named)
  if (places.length === 0 || places.some(({ at }) => at && !isInside(at))) return { kind: 'size' }
  const before = pointsAt(sheet.points, named)
  if (sameJsonValue(before, named)) return { kind: 'already' }
  const isStored = store.sheets.changePoints(id, sheet.points, withNamed(sheet.points, named))
  return isStored ? { spriteSetId: id, points: { before, after: named } } : { kind: 'not-stored' }
}

/** Takes such a step back, unless one of its places was moved since. */
export function takePointsBack(store: FigureStore, { spriteSetId, points }: PointsStep): FigureProblem | null {
  const sheet = figureOf(store, spriteSetId)
  if (!sheet) return { kind: 'no-figure' }
  const now = pointsAt(sheet.points, points.after)
  if (sameJsonValue(now, points.before)) return { kind: 'gone' }
  const moved = placesIn(points.after).filter(({ facing, which, at }) => !sameJsonValue(now[facing]?.[which], at))
  if (moved.length > 0) return { kind: 'changed', names: moved.map(({ facing, which }) => `${which} ${facing}`) }
  const isStored = store.sheets.changePoints(spriteSetId, sheet.points, withNamed(sheet.points, points.before))
  return isStored ? null : { kind: 'not-stored' }
}

/** What came over the bus, or `null` when it is none. */
export function readNamedPoints(value: unknown): NamedPoints | null {
  const isRecord = (one: unknown): one is Record<string, unknown> => typeof one === 'object' && one !== null
  const isPlace = (at: unknown) => at === null || (isRecord(at) && Number.isFinite(at.x) && Number.isFinite(at.y))
  const isSide = (side: unknown) =>
    isRecord(side) &&
    Object.entries(side).every(([which, at]) => SET_POINTS.some((one) => one === which) && isPlace(at))
  if (!isRecord(value)) return null
  return Object.entries(value).every(([facing, side]) => SIDES.includes(facing) && isSide(side)) ? value : null
}
