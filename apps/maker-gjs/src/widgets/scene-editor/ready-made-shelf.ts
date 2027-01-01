import type Gdk from '@girs/gdk-4.0'
import {
  type BuildingInHand,
  buildingStamp,
  type EntityDefinition,
  hasDoor,
  type MapResource,
  type PieceStamp,
  type SpriteSetData,
  type TileStamp,
} from '@pixelrpg/engine'
import type { GdkSpriteSetResource, HeldBuilding, ReadyMadeCard, Tile } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { visualOf } from '../../services/entity-visuals.ts'
import type { LoadedProject } from '../../services/project-loader.ts'
import { doorPicture, type ReadyMadeRoom, ROOMS, readyMadeStamp } from '../../services/ready-made.ts'
import { type RoomOffer, roomFor } from '../../services/room-behind.ts'
import { PART_NAMES, planOf, type PlannedBuilding, STARTER_BUILDINGS } from '../../services/starter-buildings.ts'
import { READY_MADE_SHEET } from '../../services/starter-cells.ts'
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

/** A building of the open map, with the pictures of its colours. */
interface OfferedBuilding extends Pick<PlannedBuilding, 'plan'> {
  readonly name: string
  readonly parts: readonly Omit<HeldBuilding['parts'][number], 'chosen'>[]
}

/** What was taken from the shelf, for the hand. */
export interface TakenPiece {
  readonly stamp: PieceStamp
  readonly name: string
}

/** The ready-made houses and rooms of the open map, for the Brush page: a strip of houses, and all of them in its search. */
export class ReadyMadeShelf {
  private _sheet: SpriteSetData | null = null
  private _drawn: { readonly sheets: ObjectSheets; readonly holes: ReturnType<typeof holesIn> } | null = null
  private _buildings: ReadonlyMap<string, OfferedBuilding> = new Map()
  /** The colour somebody chose last for a part of a house: the next house has it too. */
  private readonly _colours = new Map<string, number>()
  /** The same house again is the same piece, so the strip of the last used shows it once. */
  private readonly _stamps = new Map<string, PieceStamp | null>()

  /** What there is to take on a map with these `sheets`: nothing where none is the starter's, also an older game's copy of it. */
  fill(sheets: readonly ListedSheet[], resource: Pick<LoadedProject['resource'], 'spriteSets'>): ReadyMadeCard[] {
    const copies = sheets.map(({ set }) => ownCopyOf(READY_MADE_SHEET, set))
    const at = copies.findIndex(Boolean)
    const [starter, own] = [sheets.at(at), copies.at(at)]
    this._sheet = starter && own ? { ...own, id: starter.id } : null
    this._drawn = null
    this._buildings = new Map()
    const sheet = this._sheet
    if (!starter || !sheet) return []
    const door = doorPicture(sheet)
    const drawn = new Map([[sheet.id, starter.set.spriteSheet ?? null]])
    const holes = holesIn(resource)
    this._drawn = { sheets: drawn, holes }
    const cardOf = (
      { id, name, words }: Pick<ReadyMadeRoom, 'id' | 'name' | 'words'>,
      stamp: PieceStamp,
      door_?: Tile,
    ) => {
      const things = door_ && door ? [{ ...door_, spriteSetId: sheet.id, spriteId: door.ids[0] }] : []
      const paintable = pictureOf(stamp, drawn, holes, { things, px: PICTURE_PX })
      return { id, name: _(name), words: _(words), paintable }
    }
    const picture = (tile: number) => starter.set.spriteSheet?.sprites[tile]?.createPaintable() ?? null
    const offered = new Map<string, OfferedBuilding>()
    const houses = STARTER_BUILDINGS.flatMap((building) => {
      const planned = planOf(building, sheet)
      if (!planned) return []
      const { plan } = planned
      const parts = planned.parts.map(({ id, colours }) => ({
        id,
        name: _(PART_NAMES[id]),
        colours: colours.map(({ name, tile }) => ({ name: _(name), paintable: picture(tile) })),
      }))
      offered.set(building.id, { plan, name: building.name, parts })
      const stamp = buildingStamp({ plan, spriteSetId: sheet.id, doorId: 'door' })
      return [{ ...cardOf(building, stamp, stamp.piece.things?.[0]), isBuilding: true }]
    })
    this._buildings = offered
    const others = ROOMS.flatMap((room) => {
      const stamp = readyMadeStamp(room, sheet)
      return stamp ? [cardOf(room, stamp, room.door)] : []
    })
    return [...houses, ...others]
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

  /** What is called `id` for the hand, with the door that `doorOf` finds for its sheet; `null` where it is not offered. */
  take(id: string, doorOf: (sheet: SpriteSetData) => string | null): TakenPiece | null {
    const sheet = this._sheet
    if (!sheet) return null
    const building = this._buildings.get(id)
    if (building) {
      const { plan, name } = building
      // Asked only then: where the game has no door yet, asking makes one.
      const doorId = hasDoor(plan) ? doorOf(sheet) : null
      return { stamp: this._building({ plan, spriteSetId: sheet.id, doorId }), name }
    }
    const room = ROOMS.find((one) => one.id === id)
    if (!room) return null
    const doorId = doorOf(sheet)
    const stamp = this._kept([room.id, sheet.id, doorId], () => readyMadeStamp(room, sheet, doorId))
    return stamp ? { stamp, name: room.name } : null
  }

  /** The building in the hand with another colour for one of its parts; from now on the others have it too. */
  recoloured({ building }: TileStamp, part: string, colour: number): TakenPiece | null {
    if (!building) return null
    this._colours.set(part, colour)
    const name = this._buildings.get(building.plan.id)?.name
    return name ? { stamp: this._building(building), name } : null
  }

  /** What the page shows of the building in `stamp`; `null` where it is none, or one of a map that is not open. */
  held(stamp: TileStamp | null | undefined): HeldBuilding | null {
    const building = stamp?.building && this._buildings.get(stamp.building.plan.id)
    if (!building || !stamp?.building) return null
    const { colours = [] } = stamp.building
    return {
      id: building.plan.id,
      parts: building.parts.map((part, i) => ({ ...part, chosen: colours[i] ?? 0 })),
    }
  }

  private _building(building: BuildingInHand): PieceStamp {
    const { plan, spriteSetId, doorId } = building
    const colours = (plan.colours ?? []).map(({ id, tiles }) => this._colourOf(id, tiles.length))
    const stamp = this._kept([plan.id, spriteSetId, doorId, colours], () => buildingStamp({ ...building, colours }))
    return stamp as PieceStamp
  }

  private _colourOf(part: string, count: number): number {
    return Math.min(this._colours.get(part) ?? 0, count - 1)
  }

  private _kept(what: unknown, make: () => PieceStamp | null): PieceStamp | null {
    const key = JSON.stringify(what)
    const known = this._stamps.get(key)
    if (known !== undefined) return known
    const stamp = make()
    this._stamps.set(key, stamp)
    return stamp
  }
}
