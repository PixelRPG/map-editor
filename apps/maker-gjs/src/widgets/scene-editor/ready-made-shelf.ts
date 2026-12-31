import type Gdk from '@girs/gdk-4.0'
import type { EntityDefinition, MapResource, PieceStamp, SpriteSetData } from '@pixelrpg/engine'
import type { GdkSpriteSetResource, ReadyMadeCard, Tile } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { visualOf } from '../../services/entity-visuals.ts'
import type { LoadedProject } from '../../services/project-loader.ts'
import { doorPicture, READY_MADE_SHEET, type ReadyMade, readyMadeStamp, SHELF } from '../../services/ready-made.ts'
import { type RoomOffer, roomFor } from '../../services/room-behind.ts'
import { ownCopyOf } from '../../services/starter-names.ts'
import { holesIn, pictureOf } from './held-pieces.ts'
import type { ObjectSheets } from './object-descriptors.ts'

/** How big the pictures are drawn: twice what the cards show, for a dense screen. */
const PICTURE_PX = 128

/** A tileset of the open map, by the name the map has for it. */
export interface ListedSheet {
  readonly id: string
  readonly set: GdkSpriteSetResource
}

/** What is behind a door, to look at before it is made. */
export interface PicturedRoom extends RoomOffer {
  readonly paintable: Gdk.Paintable | null
}

/** The ready-made houses and rooms of the open map, for the search of the Brush page. */
export class ReadyMadeShelf {
  private _sheet: SpriteSetData | null = null
  private _drawn: { readonly sheets: ObjectSheets; readonly holes: ReturnType<typeof holesIn> } | null = null
  /** The same house again is the same piece, so the strip shows it once. */
  private readonly _stamps = new Map<string, PieceStamp | null>()

  /** What there is to take on a map with these `sheets`: nothing where none is the starter's, also an older game's copy of it. */
  fill(sheets: readonly ListedSheet[], resource: Pick<LoadedProject['resource'], 'spriteSets'>): ReadyMadeCard[] {
    const copies = sheets.map(({ set }) => ownCopyOf(READY_MADE_SHEET, set))
    const at = copies.findIndex(Boolean)
    const [starter, own] = [sheets.at(at), copies.at(at)]
    this._sheet = starter && own ? { ...own, id: starter.id } : null
    this._drawn = null
    const sheet = this._sheet
    if (!starter || !sheet) return []
    const door = doorPicture(sheet)
    const drawn = new Map([[sheet.id, starter.set.spriteSheet ?? null]])
    const holes = holesIn(resource)
    this._drawn = { sheets: drawn, holes }
    return SHELF.flatMap((made) => {
      const stamp = readyMadeStamp(made, sheet)
      if (!stamp) return []
      const things = made.door && door ? [{ ...made.door, spriteSetId: sheet.id, spriteId: door.ids[0] }] : []
      const paintable = pictureOf(stamp, drawn, holes, { things, px: PICTURE_PX })
      return [{ id: made.id, name: _(made.name), words: _(made.words), paintable }]
    })
  }

  /** The room for the door on `tile` of `map`, with a picture of it; `null` where the houses are not offered. */
  roomFor(map: MapResource, tile: Tile, definition: EntityDefinition): PicturedRoom | null {
    const drawn = this._drawn
    const offer = drawn && this._sheet && roomFor(map, tile, this._sheet)
    if (!offer) return null
    const visual = visualOf(definition)
    const things = visual ? [{ ...offer.room.door, ...visual }] : []
    return { ...offer, paintable: pictureOf(offer.stamp, drawn.sheets, drawn.holes, { things, px: PICTURE_PX }) }
  }

  /** The piece called `id` for the hand, with the door that `doorOf` finds for its sheet; `null` where it is not offered. */
  take(id: string, doorOf: (sheet: SpriteSetData) => string | null): { stamp: PieceStamp; name: string } | null {
    const made = SHELF.find((one) => one.id === id)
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
