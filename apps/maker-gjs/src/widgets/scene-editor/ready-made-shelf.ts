import type Gdk from '@girs/gdk-4.0'
import {
  type BuildingInHand,
  buildingsIn,
  buildingStamp,
  type EntityDefinition,
  hasDoor,
  type MapResource,
  pictureOfBuilding,
  type PieceStamp,
  planOf,
  type SpriteSetData,
  type TileStamp,
} from '@pixelrpg/engine'
import type { GdkSpriteSetResource, HeldBuilding, ReadyMadeCard, Tile } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { visualOf } from '../../services/entity-visuals.ts'
import type { LoadedProject } from '../../services/project-loader.ts'
import {
  type DoorLook,
  doorOfBuilding,
  doorPicture,
  ROOMS,
  readyMadeStamp,
  starterDoor,
} from '../../services/ready-made.ts'
import { type RoomOffer, roomFor } from '../../services/room-behind.ts'
import { buildingWords } from '../../services/shipped-building-names.ts'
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
interface OfferedBuilding {
  readonly id: string
  readonly name: string
  readonly inHand: BuildingInHand
  readonly parts: readonly Omit<HeldBuilding['parts'][number], 'chosen'>[]
}

/** What was taken from the shelf, for the hand, with its name in the words of the app. */
export interface TakenPiece {
  readonly stamp: PieceStamp
  readonly name: string
}

/** The buildings and rooms of the open map, for the Brush page: a strip of buildings, and all of them in its search. */
export class ReadyMadeShelf {
  /** The map's copy of the starter's sheet: the rooms and the door of a new house are made of it. */
  private _sheet: SpriteSetData | null = null
  private _drawn: { readonly sheets: ObjectSheets; readonly holes: ReturnType<typeof holesIn> } | null = null
  private _buildings: readonly OfferedBuilding[] = []
  /** What the colour is called that somebody chose last for a part of a house: the next house has it too, if it comes in it. */
  private readonly _colours = new Map<string, string>()
  /** The same house again is the same piece, so the strip of the last used shows it once. */
  private readonly _stamps = new Map<string, PieceStamp | null>()

  /** What there is to take on a map with these `sheets`: the buildings each of them has, and the rooms where one is the starter's, also an older game's copy of it. */
  fill(sheets: readonly ListedSheet[], resource: Pick<LoadedProject['resource'], 'spriteSets'>): ReadyMadeCard[] {
    const copies = sheets.map(({ id, set }) => {
      const own = ownCopyOf(READY_MADE_SHEET, set)
      return own && { ...own, id }
    })
    const at = copies.findIndex(Boolean)
    const sheet = copies.at(at) ?? null
    const drawn = new Map(sheets.map(({ id, set }) => [id, set.spriteSheet ?? null]))
    const holes = holesIn(resource)
    this._sheet = sheet
    this._drawn = { sheets: drawn, holes }
    this._buildings = []
    const door = sheet && doorPicture(sheet)
    const picture = (stamp: PieceStamp, door_?: Tile) => {
      const things = door_ && door ? [{ ...door_, spriteSetId: door.spriteSetId, spriteId: door.ids[0] }] : []
      return pictureOf(stamp, drawn, holes, { things, px: PICTURE_PX })
    }
    const houses = sheets.flatMap(({ set, id }, i) =>
      // A second copy of the starter's sheet has nothing new.
      copies[i] && i !== at ? [] : this._offer(copies[i] ?? { ...set.data, id }, set, picture),
    )
    const rooms = ROOMS.flatMap((room) => {
      const stamp = sheet && readyMadeStamp(room, sheet)
      return stamp
        ? [{ id: room.id, name: _(room.name), words: _(room.words), paintable: picture(stamp, room.door) }]
        : []
    })
    return [...houses, ...rooms]
  }

  /** The buildings of `sheet`; `pictureOf` draws one, with its door. */
  private _offer(
    sheet: SpriteSetData,
    { spriteSheet }: GdkSpriteSetResource,
    pictureOf: (stamp: PieceStamp, door?: Tile) => Gdk.Paintable | null,
  ): ReadyMadeCard[] {
    const pictureOfTile = (tile: number) => spriteSheet?.sprites[tile]?.createPaintable() ?? null
    return buildingsIn(sheet).flatMap((building) => {
      const planned = planOf(building, sheet)
      if (!planned) return []
      const { plan } = planned
      const isTaken = this._buildings.some(({ id }) => id === plan.id)
      const id = isTaken ? `${sheet.id}/${plan.id}` : plan.id
      const name = buildingWords(building.name)
      const parts = planned.parts.map((part) => ({
        id: part.id,
        name: buildingWords(part.name),
        colours: part.colours.map(({ name: colour, tile }) => ({
          name: buildingWords(colour),
          paintable: pictureOfTile(tile),
        })),
      }))
      const inHand = { plan, spriteSetId: sheet.id }
      this._buildings = [...this._buildings, { id, name, inHand, parts }]
      const stamp = buildingStamp({ ...inHand, doorId: 'door' })
      const block = pictureOfBuilding(sheet, plan)
      return [
        {
          id,
          name,
          words: building.words ? buildingWords(building.words) : name,
          // Another sheet has the door in its drawing.
          paintable: pictureOf(stamp, sheet === this._sheet ? stamp.piece.things?.[0] : undefined),
          isBuilding: true,
          ...(block && { onSheet: { spriteSetId: sheet.id, block } }),
        },
      ]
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

  /**
   * What is called `id` for the hand; `null` where it is not offered. `doorOf` finds its door, as it looks
   * in its drawing, or on the map's copy of the starter's sheet for what is made of that.
   */
  take(id: string, doorOf: (look: DoorLook) => string | null): TakenPiece | null {
    const sheet = this._sheet
    const building = this._buildings.find((one) => one.id === id)
    if (building) {
      const { inHand, name } = building
      // Asked only then: where the game has no door yet, asking makes one.
      const doorId = hasDoor(inHand.plan)
        ? doorOf(doorOfBuilding(inHand, inHand.spriteSetId === sheet?.id ? sheet : null))
        : null
      return { stamp: this._building({ ...inHand, doorId }), name }
    }
    const room = ROOMS.find((one) => one.id === id)
    if (!room || !sheet) return null
    const doorId = doorOf(starterDoor(sheet))
    const stamp = this._kept([room.id, sheet.id, doorId], () => readyMadeStamp(room, sheet, doorId))
    return stamp ? { stamp, name: _(room.name) } : null
  }

  /** What the building of `spriteSetId` is called here, `null` while it is not offered. */
  idOf(spriteSetId: string, building: string): string | null {
    const isIt = ({ inHand }: OfferedBuilding) => inHand.spriteSetId === spriteSetId && inHand.plan.id === building
    return this._buildings.find(isIt)?.id ?? null
  }

  /** The building in the hand with another colour for one of its parts; from now on the others have it too. */
  recoloured({ building }: TileStamp, part: string, colour: number): TakenPiece | null {
    if (!building) return null
    const offered = this._offered(building)
    const name = offered?.parts.find(({ id }) => id === part)?.colours[colour]?.name
    if (name !== undefined) this._colours.set(part, name)
    return offered ? { stamp: this._building(building), name: offered.name } : null
  }

  /** What the page shows of the building in `stamp`; `null` where it is none, or one of a map that is not open. */
  held(stamp: TileStamp | null | undefined): HeldBuilding | null {
    const offered = stamp?.building && this._offered(stamp.building)
    if (!offered || !stamp?.building) return null
    const { colours = [] } = stamp.building
    return { id: offered.id, parts: offered.parts.map((part, i) => ({ ...part, chosen: colours[i] ?? 0 })) }
  }

  private _offered({ plan, spriteSetId }: BuildingInHand): OfferedBuilding | undefined {
    return this._buildings.find(({ inHand }) => inHand.plan.id === plan.id && inHand.spriteSetId === spriteSetId)
  }

  private _building(building: BuildingInHand): PieceStamp {
    const { plan, spriteSetId, doorId } = building
    const colours = this._offered(building)?.parts.map((part) => this._colourOf(part)) ?? []
    // With all of its plan: somebody may say anew how it gets larger.
    const stamp = this._kept([plan, spriteSetId, doorId, colours], () => buildingStamp({ ...building, colours }))
    return stamp as PieceStamp
  }

  private _colourOf({ id, colours }: OfferedBuilding['parts'][number]): number {
    const wanted = this._colours.get(id)
    return Math.max(
      0,
      colours.findIndex(({ name }) => name === wanted),
    )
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
