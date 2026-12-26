import type { PieceStamp, SpriteSetData } from '@pixelrpg/engine'
import type { GdkSpriteSetResource, ReadyMadeCard } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { LoadedProject } from '../../services/project-loader.ts'
import { doorPicture, READY_MADE, type ReadyMade, readyMadeStamp } from '../../services/ready-made.ts'
import { starterOf } from '../../services/starter-names.ts'
import { holesIn, pictureOf } from './held-pieces.ts'

/** The sheet the houses are made of, as the starter calls it. */
const SHEET_ID = 'roguelike'

/** How big the pictures are drawn: twice what the cards show, for a dense screen. */
const PICTURE_PX = 128

/** A tileset of the open map, by the name the map has for it. */
export interface ListedSheet {
  readonly id: string
  readonly set: GdkSpriteSetResource
}

/** The ready-made houses of the open map, for the search of the Brush page. */
export class ReadyMadeShelf {
  private _sheet: SpriteSetData | null = null
  /** The same house again is the same piece, so the strip shows it once. */
  private readonly _stamps = new Map<string, PieceStamp | null>()

  /** What there is to take on a map with these `sheets`: nothing where none is the starter's, also an older game's copy of it. */
  fill(sheets: readonly ListedSheet[], resource: Pick<LoadedProject['resource'], 'spriteSets'>): ReadyMadeCard[] {
    const starter = sheets.find(({ set }) => starterOf(set)?.id === SHEET_ID)
    this._sheet = starter ? { ...starter.set.data, id: starter.id } : null
    const sheet = this._sheet
    if (!starter || !sheet) return []
    const door = doorPicture(sheet)
    const drawn = new Map([[sheet.id, starter.set.spriteSheet ?? null]])
    return READY_MADE.flatMap((made) => {
      const stamp = readyMadeStamp(made, sheet)
      if (!stamp) return []
      const things = made.door && door ? [{ ...made.door, spriteSetId: sheet.id, spriteId: door.ids[0] }] : []
      const paintable = pictureOf(stamp, drawn, holesIn(resource), { things, px: PICTURE_PX })
      return [{ id: made.id, name: _(made.name), words: _(made.words), paintable }]
    })
  }

  /** The piece called `id` for the hand, with the door that `doorOf` finds for its sheet; `null` where it is not offered. */
  take(id: string, doorOf: (sheet: SpriteSetData) => string | null): { stamp: PieceStamp; name: string } | null {
    const made = READY_MADE.find((one) => one.id === id)
    const stamp = made && this._sheet && this._stampOf(made, this._sheet, made.door ? doorOf(this._sheet) : null)
    return stamp ? { stamp, name: made.name } : null
  }

  private _stampOf(made: ReadyMade, sheet: SpriteSetData, doorId: string | null): PieceStamp | null {
    const key = JSON.stringify([made.id, sheet.id, doorId])
    const known = this._stamps.get(key)
    if (known !== undefined) return known
    const stamp = readyMadeStamp(made, sheet, doorId)
    this._stamps.set(key, stamp)
    return stamp
  }
}
