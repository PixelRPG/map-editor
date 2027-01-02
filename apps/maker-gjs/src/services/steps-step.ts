import {
  isDrawnMovement,
  isOwnMovement,
  isPlainFilename,
  isReadyMovement,
  isSmallEnough,
  MOST_OWN_STEPS,
  type OwnMovement,
  type PictureMovement,
  type ReadyMovement,
  sameJsonValue,
} from '@pixelrpg/engine'

import type { FigureProblem } from './figure-pictures.ts'
import { type MovesStore, saidByTiles } from './moves-in-game.ts'
import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'

/** How a picture moves that no person drew steps for; `null` stands still. */
type Movement = OwnMovement | ReadyMovement | null

/** A picture that an assistant gave steps to move in: how it moved before, and how since. Its first tile speaks for all. */
export interface StepsStep {
  readonly place: PicturePlace | PiecePlace
  readonly moves: { readonly before: Movement; readonly after: Movement }
}

export const isStepsStep = (step: object): step is StepsStep => 'moves' in step

/** How the whole picture moves now; `undefined` for some tiles of a larger one. Steps on any of its tiles count. */
export function movementAt(store: MovesStore, place: StepsStep['place']): PictureMovement | null | undefined {
  const now = saidByTiles(store, place)?.now()
  return now && (now.find(hasDrawnSteps) ?? now[0] ?? null)
}

/** Whether somebody drew its steps, a person or an assistant. */
export const hasDrawnSteps = (moves: PictureMovement | null | undefined): boolean =>
  isOwnMovement(moves) || isDrawnMovement(moves)

/** Whether it is the picture of `step`, and moves as that step left it. */
export const isAsLeft = (step: StepsStep, place: StepsStep['place'], now: PictureMovement | null): boolean =>
  step.place.spriteSetId === place.spriteSetId &&
  sameJsonValue(tilesOf(step.place), tilesOf(place)) &&
  sameJsonValue(step.moves.after, now)

/** Lets the picture move in new steps, unless it moves in another way by now than whoever drew them saw. */
export function giveSteps(store: MovesStore, { place, moves }: StepsStep): StepsStep | FigureProblem {
  const [now, picture] = [movementAt(store, place), store.pictures.read(place)]
  if (now === undefined || !picture) return { kind: 'no-figure' }
  const { before, after } = moves
  if (!after || isReadyMovement(after) || after.steps.length > MOST_OWN_STEPS || !isSmallEnough(picture)) {
    return { kind: 'size' }
  }
  if (!sameJsonValue(now, before)) return { kind: 'changed', names: [] }
  return say(store, place, after) ? { place, moves } : { kind: 'not-stored' }
}

/** Lets it move as before `step`, unless somebody chose another way or drew in its steps since. */
export function takeStepsBack(store: MovesStore, { place, moves }: StepsStep): FigureProblem | null {
  const now = movementAt(store, place)
  if (now === undefined) return { kind: 'no-figure' }
  if (sameJsonValue(now, moves.before)) return { kind: 'gone' }
  if (!sameJsonValue(now, moves.after)) return { kind: 'changed', names: [] }
  return say(store, place, moves.before) ? null : { kind: 'not-stored' }
}

const say = (store: MovesStore, place: StepsStep['place'], moves: Movement): boolean =>
  saidByTiles(store, place)?.change(tilesOf(place).map((_id, at) => (at === 0 && moves) || undefined)) ?? false

/** What came over the bus or out of a file, or `null` when it is none. */
export function readStepsStep({ place, moves }: Readonly<Record<string, unknown>>): StepsStep | null {
  const { before, after } = (moves ?? {}) as Partial<StepsStep['moves']>
  const isMovement = (one: unknown): one is Movement => one === null || isOwnMovement(one) || isReadyMovement(one)
  return isPlace(place) && isMovement(before) && isMovement(after) ? { place, moves: { before, after } } : null
}

function isPlace(value: unknown): value is StepsStep['place'] {
  const { spriteSetId, spriteId, spriteIds, columns } = (value ?? {}) as Record<string, unknown>
  const isTile = (id: unknown) => Number.isSafeInteger(id) && Number(id) >= 0
  const isPiece = Array.isArray(spriteIds) && spriteIds.length > 0 && spriteIds.every(isTile) && Number(columns) >= 1
  return (
    typeof spriteSetId === 'string' &&
    isPlainFilename(spriteSetId) &&
    (isTile(spriteId) || (isPiece && Number.isSafeInteger(columns)))
  )
}
