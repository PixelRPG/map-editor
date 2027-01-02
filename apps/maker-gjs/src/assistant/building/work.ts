import type { Picture } from '@pixelrpg/drawing'
import type { MapResource, SpriteSetResource } from '@pixelrpg/engine'

import type { PicturePlace, PiecePlace } from '../../services/picture-edits.ts'
import type { Asked } from '../asked.ts'
import type { TileMoves } from '../../services/whole-ground.ts'
import type { Names } from './names.ts'

/** What a change is worked out with: the copy of the game, and what stays as it is in its files. */
export interface Work {
  readonly names: Names
  /** The maps for their walls: as they are in the game, or as this call painted them. */
  readonly ground: Map<string, MapResource>
  /** Those of the game, until the call makes a bridge of a ground. */
  readonly sheets: Map<string, SpriteSetResource>
  /** What is drawn at these places of one sheet; `null` when it cannot be read. */
  pictures(places: readonly (PicturePlace | PiecePlace)[]): readonly Picture[] | null
  /** Whether a person drew the steps of this picture, which now says `moves`. Nobody takes those away from them. */
  hasStepsOfSomebody(place: PicturePlace | PiecePlace, moves: TileMoves): boolean
}

/** What help says of a name for something new. */
export const A_NEW_NAME = '"a name" or {"en": "a name", "de": "ein Name"}'

/** A kind of change, by the field that names what it is about. */
export interface ChangeKind {
  /** What the field that names it takes, where that is no name. */
  readonly itself?: string
  /** Its other fields, each with what help says of it. */
  readonly fields: Readonly<Record<string, string>>
  /** The kinds whose fields it takes as well. */
  readonly takes?: readonly string[]
  /** What else help says of it, a line each. */
  readonly about?: readonly string[]
  /** Something it can do, as a call would send it. A spec builds each of them. */
  readonly example: Readonly<Record<string, unknown>>
  /**
   * Gives what is new its name, and answers what does the rest: by then all that
   * is new in the call has one, so somebody can ask for an item that comes below.
   */
  begin(asked: Asked, work: Work): () => void
}
