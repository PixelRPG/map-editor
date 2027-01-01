import { colourAt, joinedPicture, type Picture, withChange, withStep } from '@pixelrpg/drawing'
import {
  isDrawnMovement,
  isOwnMovement,
  isReadyMovement,
  movementOf,
  type OwnMovement,
  type PictureMovement,
  pictureStepAt,
  pictureSteps,
  pieceOfSprite,
  sameJsonValue,
  untilNextStep,
  withoutPixels,
} from '@pixelrpg/engine'
import type { ChosenMovement, Moment, MovesInGame } from '@pixelrpg/gjs'

import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'
import { searchedPictures } from './starter-names.ts'

export type MovesStore = Pick<ProjectStore, 'pictures' | 'sheets' | 'resource'>

/** What each tile of a picture says about how it moves, in the order of its tiles. */
type TileMoves = readonly (PictureMovement | undefined)[]

/** Steps of many different lengths would go on for ever until they meet again. */
const MOST_MOMENTS = 64
const HERE = { x: 0, y: 0 }

/**
 * How a picture of the game moves, for the drawing page. `undefined` for some tiles of a larger picture: that one
 * moves as a whole, and its first tile says how.
 */
export function movesInGame(store: MovesStore, place: PicturePlace | PiecePlace): MovesInGame | undefined {
  const tiles = saidByTiles(store, place)
  if (!tiles) return undefined
  // Kept for as long as the page is open, so that looking at a ready-made way loses nothing.
  let drawn: TileMoves = []
  const read = (): ChosenMovement => {
    const moves = tiles.now()
    const [first] = moves
    if (isReadyMovement(first)) return { way: first.way, speed: first.speed ?? 'usual' }
    if (!isOwnMovement(first) && !moves.some(isDrawnMovement)) return { way: 'still', speed: 'usual' }
    drawn = moves
    return { way: 'own', speed: 'usual' }
  }
  return {
    read,
    own() {
      read()
      const [first] = drawn
      return isOwnMovement(first) ? momentsOfOwn(store, place, first) : momentsOfDrawn(store, place, drawn)
    },
    choose(movement) {
      tiles.change(movement.way === 'own' ? drawn : sayingAll(tilesOf(place), movement))
    },
  }
}

/** What the tiles of a whole picture say about how it moves, and the one way to say something else. */
export function saidByTiles(store: MovesStore, place: PicturePlace | PiecePlace) {
  if (!isWhole(store, place)) return null
  const { spriteSetId } = place
  const ids = tilesOf(place)
  const now = (): TileMoves => {
    const sheet = store.resource?.spriteSets.get(spriteSetId)?.data
    return ids.map((id) => movementOf(sheet, id) ?? undefined)
  }
  const write = (moves: TileMoves) =>
    store.sheets.setMovement(spriteSetId, new Map(ids.map((id, at) => [id, moves[at]])))
  return {
    now,
    /** One step of the picture's own Undo, refused once a friend chose something else. What they drew is no choice. */
    change(after: TileMoves): boolean {
      const before = now()
      if (!write(after)) return false
      let left = after
      store.pictures.addStep(place, {
        canSwitch: () => sameJsonValue(now().map(withoutPixels), left.map(withoutPixels)),
        switch(isOn) {
          const next = isOn ? after : before
          const isDone = write(next)
          if (isDone) left = next
          return isDone
        },
      })
      return true
    },
  }
}

function momentsOfOwn({ pictures }: MovesStore, place: PicturePlace | PiecePlace, { steps }: OwnMovement) {
  const picture = pictures.read(place)
  return picture ? steps.map((step): Moment => ({ picture: withStep(picture, step), ms: step.duration })) : []
}

/** What the tiles of a picture say when it moves in a ready-made way or stands still: the first one speaks for all. */
export const sayingAll = (ids: readonly number[], movement: ChosenMovement): TileMoves =>
  ids.map((_id, at) => saying(movement, at))

/** What tile `at` of a picture says. */
function saying({ way, speed }: ChosenMovement, at: number): PictureMovement | undefined {
  if (at > 0 || way === 'still' || way === 'own') return undefined
  return speed === 'usual' ? { way } : { way, speed }
}

function isWhole({ resource }: MovesStore, place: PicturePlace | PiecePlace): boolean {
  const sheet = resource?.spriteSets.get(place.spriteSetId)
  if (!sheet?.data) return false
  const ids = tilesOf(place)
  const inPiece = pieceOfSprite(searchedPictures({ data: sheet.data, path: sheet.path }), ids[0])
  if (!inPiece) return ids.length === 1
  const { x, y, piece } = inPiece
  return x === 0 && y === 0 && piece.columns * piece.rows === ids.length
}

/** The whole picture each time one of its tiles takes another step. */
export function momentsOfDrawn(
  { pictures }: MovesStore,
  place: PicturePlace | PiecePlace,
  moves: TileMoves,
): readonly Moment[] {
  const ids = tilesOf(place)
  const tiles = ids.map((id, at) => {
    const now = moves[at]
    const frames = isDrawnMovement(now) ? now.frames : [{ spriteId: id, duration: Number.POSITIVE_INFINITY }]
    return { frames, steps: pictureSteps(frames, 'together') }
  })
  const moving = tiles.flatMap(({ frames, steps }) => (frames.length > 1 ? [steps] : []))
  const loopMs = Math.max(0, ...moving.map((steps) => steps.loopMs))
  const moments: Moment[] = []
  for (let ms = 0; ms < loopMs && moments.length < MOST_MOMENTS; ) {
    const shown = tiles.map(({ frames, steps }) => frames[pictureStepAt(steps, ms, HERE)])
    const read = pictures.readTiles({
      spriteSetId: place.spriteSetId,
      spriteIds: shown.map(({ spriteId }) => spriteId),
      columns: 1,
    })
    if (!read) return []
    const turned = read.map((tile, at) => (shown[at].mirrored ? turnedRound(tile) : tile))
    const next = Math.min(loopMs - ms, ...moving.map((steps) => untilNextStep(steps, ms)))
    moments.push({ picture: joinedPicture(turned, 'columns' in place ? place.columns : 1), ms: next })
    ms += next
  }
  return moments
}

/** Not by way of letters, of which there may be too few for its colours. */
const turnedRound = (picture: Picture): Picture =>
  withChange(picture, {
    cells: Array.from({ length: picture.width * picture.height }, (_, at) => {
      const [x, y] = [at % picture.width, Math.floor(at / picture.width)]
      return [x, y, colourAt(picture, picture.width - 1 - x, y)]
    }),
  })
