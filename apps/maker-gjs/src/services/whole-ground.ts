import type { Picture } from '@pixelrpg/drawing'
import { isReadyMovement, pieceOfSprite, type PictureMovement, terrainIndexOf } from '@pixelrpg/engine'
import { type ChosenMovement, type Moment, momentsToChoose } from '@pixelrpg/gjs/picture-moves'

import { isOwnGrounds } from './own-ground-ids.ts'
import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'
import { type SearchedSet, searchedPictures } from './starter-names.ts'
import { wholePicture } from './whole-picture.ts'

type Place = PicturePlace | PiecePlace

/** What each tile of a picture says about how it moves, in the order of its tiles. */
export type TileMoves = readonly (PictureMovement | undefined)[]

/** What was made with one brush: many pictures, and yet one pond. */
export interface Ground {
  readonly name: string
  /** Whether somebody drew it in the app. */
  readonly isOwn: boolean
  /** Without the one somebody looks at. */
  readonly others: readonly Place[]
}

/** The ground that a picture is a piece of; `null` where there is none, or nothing else in it. */
export function groundOf(sheet: SearchedSet, place: Place): Ground | null {
  const own = tilesOf(place)
  const grounds = terrainIndexOf(sheet.data)
  const ground = grounds.get(own[0])
  if (!ground) return null
  const ids = sheet.data.sprites.flatMap(({ id }) => (grounds.get(id) === ground && !own.includes(id) ? [id] : []))
  const { places: others } = picturesOf(sheet, place.spriteSetId, ids)
  return others.length > 0 ? { name: ground.name || ground.id, isOwn: isOwnGrounds(place.spriteSetId), others } : null
}

/**
 * The pictures that `ids` are tiles of: each once, one of several tiles whole. What is too large to move is not among
 * them. `spriteSetId` is how the game calls the sheet, which may have another name in its file.
 */
export function picturesOf(sheet: SearchedSet, spriteSetId: string, ids: readonly number[]) {
  const pictures = searchedPictures(sheet)
  const places = new Map<number, Place>()
  const tooLarge: number[] = []
  for (const spriteId of ids) {
    const place = { spriteSetId, spriteId }
    const whole = wholePicture(sheet, place)
    if (whole) places.set(whole.spriteIds[0], whole)
    else if (pieceOfSprite(pictures, spriteId)) tooLarge.push(spriteId)
    else places.set(spriteId, place)
  }
  return { places: [...places.values()], tooLarge }
}

/**
 * One picture of several for which somebody chooses `movement` at once. Where nothing in it can move like that, as on
 * the sand around a pond, it has no `moments` and stands still; only steps somebody drew stay as they are.
 */
export function movingAlong(
  picture: Picture,
  now: TileMoves,
  movement: ChosenMovement,
  isOwnGround: boolean,
): { readonly moments: readonly Moment[]; readonly after: TileMoves } {
  const { way, speed } = movement
  const moments = way === 'still' || way === 'own' ? [] : momentsToChoose(picture, { way, speed }, isOwnGround)
  const isToSay = way === 'still' || moments.length > 0
  return {
    moments,
    after: isToSay ? sayingAll(now, movement) : now.map((moves) => (isReadyMovement(moves) ? undefined : moves)),
  }
}

/** What the tiles of a picture say when it moves in a ready-made way or stands still: the first one speaks for all. */
export const sayingAll = (tiles: readonly unknown[], movement: ChosenMovement): TileMoves =>
  tiles.map((_tile, at) => saying(movement, at))

/** What tile `at` of a picture says. */
function saying({ way, speed }: ChosenMovement, at: number): PictureMovement | undefined {
  if (at > 0 || way === 'still' || way === 'own') return undefined
  return speed === 'usual' ? { way } : { way, speed }
}
