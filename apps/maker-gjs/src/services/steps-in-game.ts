import {
  NEIGHBOURS_OF,
  type Picture,
  type PixelChange,
  type StepPixels,
  stepsOfMoments,
  withStep,
} from '@pixelrpg/drawing'
import {
  editNameOf,
  isDrawnMovement,
  isOwnMovement,
  isReadyMovement,
  MOST_OWN_STEPS,
  type OwnMovement,
  type OwnMovementStep,
  PICTURE_STEP,
} from '@pixelrpg/engine'
import { type Moment, readyMoments } from '@pixelrpg/gjs/picture-moves'

import { momentsOfDrawn, type MovesStore, saidByTiles } from './moves-in-game.ts'
import type { PicturePlace, PiecePlace } from './picture-edits.ts'
import type { TileMoves } from './whole-ground.ts'

/** One step of a picture, as one draws on it. */
export interface StepInGame {
  /** `PICTURE_STEP` is the picture itself: strokes on it are strokes on the picture, and it stays the first. */
  readonly id: string
  readonly ms: number
  readonly picture: Picture
}

/** How long a new step stays. */
export const STEP_MS = 400

/**
 * The steps somebody draws on a picture of the game, for the drawing page. `null` for some tiles of a larger one.
 * Each of these is one Undo, in one row with the strokes on the picture. What a friend did meanwhile stays: two people
 * who draw on two steps, or on one, lose nothing.
 */
export function stepsInGame(store: MovesStore, place: PicturePlace | PiecePlace) {
  const tiles = saidByTiles(store, place)
  if (!tiles) return null
  const own = (): OwnMovement | null => {
    const [first] = tiles.now()
    return isOwnMovement(first) ? first : null
  }
  /** The first tile speaks for all of them. */
  const put = (moves: OwnMovement): boolean =>
    tiles.change(tiles.now().map((_was, at) => (at === 0 ? moves : undefined)))
  const edit = (id: string, next: (steps: readonly OwnMovementStep[], at: number) => readonly OwnMovementStep[]) => {
    const now = own()
    const at = now?.steps.findIndex((step) => step.id === id) ?? -1
    return !!now && at >= 0 && put({ ...now, steps: next(now.steps, at) })
  }
  return {
    /** The picture itself and its steps. Empty for one that moves in another way, or not at all. */
    list(): readonly StepInGame[] {
      const [now, picture] = [own(), store.pictures.read(place)]
      if (!now || !picture) return []
      return now.steps.map((step) => ({ id: step.id, ms: step.duration, picture: withStep(picture, step) }))
    },
    /** Draw the steps from now on: they begin as it moves at this moment, and with one copy where it stands still. */
    begin(): boolean {
      const picture = own() ? null : store.pictures.read(place)
      return !!picture && put(beginning(picture, tiles.now(), () => momentsOfDrawn(store, place, tiles.now())))
    },
    /** A copy of a step, right behind it. Answers its id, `null` where there is no room for one more. */
    add(behind: string): string | null {
      const id = newId()
      const isDone =
        (own()?.steps.length ?? MOST_OWN_STEPS) < MOST_OWN_STEPS &&
        edit(behind, (steps, at) => {
          // The picture itself often rests for long, and a step that does would look like the end of the movement.
          const duration = behind === PICTURE_STEP ? STEP_MS : steps[at].duration
          return steps.toSpliced(at + 1, 0, { ...steps[at], id, duration })
        })
      return isDone ? id : null
    },
    remove: (id: string): boolean => id !== PICTURE_STEP && edit(id, (steps, at) => steps.toSpliced(at, 1)),
    /** One place earlier or later. The picture itself stays the first. */
    move(id: string, by: -1 | 1): boolean {
      return edit(id, (steps, at) => {
        const to = at + by
        return at < 1 || to < 1 || to >= steps.length ? steps : steps.toSpliced(at, 1).toSpliced(to, 0, steps[at])
      })
    },
    stay: (id: string, ms: number): boolean => edit(id, (steps, at) => steps.with(at, { ...steps[at], duration: ms })),
    /** Draw on a step. Answers the name of the edit, as a stroke on the picture does. */
    change: (id: string, change: PixelChange): string | null =>
      id === PICTURE_STEP ? store.pictures.change(place, change) : store.pictures.steps.change(place, id, change),
  }
}

const newId = (): string => editNameOf({})

function beginning(picture: Picture, now: TileMoves, drawn: () => readonly Moment[]): OwnMovement {
  const [first] = now
  const moments = isReadyMovement(first) ? readyMoments(picture, first.way, first.speed ?? 'usual') : drawn()
  const steps = stepsOfMoments(picture, moments, MOST_OWN_STEPS)
  const all = steps.length > 1 ? steps : [0, 1].map(() => ({ ms: STEP_MS, pixels: {} }))
  return ownMovementOf(all, now)
}

/** These steps, the picture itself first, for a picture that says `now` how it moves: its neighbours go along as before. */
export function ownMovementOf(
  steps: readonly { readonly ms: number; readonly pixels: StepPixels }[],
  now: TileMoves,
): OwnMovement {
  const [first] = now
  const neighbours = isReadyMovement(first)
    ? NEIGHBOURS_OF[first.way]
    : isOwnMovement(first)
      ? first.neighbours
      : now.find(isDrawnMovement)?.neighbours
  return {
    steps: steps.map(({ ms, pixels }, at) => ({ id: at === 0 ? PICTURE_STEP : newId(), duration: ms, ...pixels })),
    ...(neighbours && neighbours !== 'apart' && { neighbours }),
  }
}
