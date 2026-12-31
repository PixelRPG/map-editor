import type { MapResource, SpriteSetData } from '@pixelrpg/engine'

import type { Asked } from '../asked.ts'
import type { Names } from './names.ts'

/** What a change is worked out with: the copy of the game, and what stays as it is in its files. */
export interface Work {
  readonly names: Names
  /** The maps as they are in the game, for their walls. */
  readonly ground: ReadonlyMap<string, MapResource>
  readonly sheets: ReadonlyMap<string, { readonly data?: SpriteSetData | null }>
}

/** A kind of change, by the field that names what it is about. */
export interface ChangeKind {
  /** Its other fields, each with what help says of it. */
  readonly fields: Readonly<Record<string, string>>
  /** The kinds whose fields it takes as well. */
  readonly takes?: readonly string[]
  /** Something it can do, as a call would send it. A spec builds each of them. */
  readonly example: Readonly<Record<string, unknown>>
  /**
   * Gives what is new its name, and answers what does the rest: by then all that
   * is new in the call has one, so somebody can ask for an item that comes below.
   */
  begin(asked: Asked, work: Work): () => void
}
