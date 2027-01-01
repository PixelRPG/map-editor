import {
  buildingsIn,
  type EntityDefinition,
  makePlacementId,
  type MapData,
  type MapResource,
  type ObjectPlacement,
  type PieceStamp,
  sameJsonValue,
  type SpriteSetData,
  type TileSprite,
} from '@pixelrpg/engine'
import type { DoorFacing, Tile } from '@pixelrpg/gjs'
// The way that a spec can take too.
import { withDoorTargetComponents } from '@pixelrpg/gjs/door-target'

import { draftMapData } from './project-store-maps.ts'
import { type ReadyMadeRoom, ROOMS, readyMadeStamp } from './ready-made.ts'
import { cellsOf } from './starter-cells.ts'

/** A ready-made room as one door is offered it. */
export interface RoomOffer {
  readonly room: ReadyMadeRoom
  readonly stamp: PieceStamp
  /** Whether the door is one of a house or a cave: not one that stands alone, and not the way out of a room. */
  readonly belongs: boolean
}

/** The room for the door on `tile` of `map`, by what is around it; `null` where `sheet` has lost one of its tiles. */
export function roomFor(map: MapResource, tile: Tile, sheet: SpriteSetData): RoomOffer | null {
  const around = tilesAround(map, tile, sheet)
  const counts = ROOMS.map((room) => around.filter((at) => roomOf(at)?.id === room.id).length)
  const most = Math.max(...counts)
  const room = ROOMS[counts.indexOf(most)]
  const stamp = readyMadeStamp({ tiles: room.tiles }, sheet)
  const drawn = drawnColours(sheet)
  return stamp && { room, stamp, belongs: most > 0 && !ROOMS.some((inside) => isWayOutOf(inside, around, drawn)) }
}

/**
 * The cells of the rooms and caves of `sheet` in every colour, and of the rocks that take turns,
 * each with the one cell that stands for it. What is not in it stands for itself.
 */
function drawnColours(sheet: SpriteSetData): ReadonlyMap<string, string> {
  const cells = new Map(sheet.sprites.map(({ id, col, row }) => [id, `${col},${row}`]))
  const inside = buildingsIn(sheet).filter((building) => building.inside)
  const pairs = inside.flatMap(({ colours = [], mixed = [] }) =>
    colours.flatMap(({ tiles: [drawn, ...others] }) =>
      drawn.flatMap((tile, i) => {
        const one = cells.get(mixed.includes(tile) ? mixed[0] : tile)
        return [tile, ...others.map((colour) => colour[i])].flatMap((other) => {
          const cell = cells.get(other)
          return one && cell ? [[cell, one] as const] : []
        })
      }),
    ),
  )
  return new Map(pairs)
}

/** Whether the door these tiles are `around` stands in the doorway of a room, whatever its colours. Its walls speak for a house, too. */
function isWayOutOf(
  { tiles, door }: ReadyMadeRoom,
  around: readonly SheetTile[],
  drawn: ReadonlyMap<string, string>,
): boolean {
  const inWall = [-1, 0, 1].flatMap((x) => [-1, 0].map((y) => ({ x, y })))
  return tiles.map(cellsOf).every((drawing) =>
    inWall.every(({ x, y }) => {
      const cell = drawing[door.y + y][door.x + x]
      return (
        cell === '.' || around.some((tile) => tile.at === (drawn.get(cell) ?? cell) && tile.x === x && tile.y === y)
      )
    }),
  )
}

interface SheetTile {
  /** Its cell in the sheet, of a room and a cave in the colour they are drawn in. */
  readonly at: string
  /** Counted from the door. */
  readonly x: number
  readonly y: number
  readonly tags: readonly string[]
}

/** What is painted on the tile and on the eight around it. */
function tilesAround(map: MapResource, { x, y }: Tile, sheet: SpriteSetData): SheetTile[] {
  const { id, sprites } = sheet
  const drawn = drawnColours(sheet)
  map.syncShadowToMapData()
  const byId = new Map(sprites.map((sprite) => [sprite.id, sprite]))
  return map.mapData.layers
    .flatMap((layer) => layer.sprites ?? [])
    .filter((tile) => tile.spriteSetId === id && Math.abs(tile.x - x) <= 1 && Math.abs(tile.y - y) <= 1)
    .flatMap((tile) => {
      const sprite = byId.get(tile.spriteId)
      const from = { x: tile.x - x, y: tile.y - y }
      if (!sprite) return []
      const cell = `${sprite.col},${sprite.row}`
      return [{ ...from, at: drawn.get(cell) ?? cell, tags: sprite.tags ?? [] }]
    })
}

/** The room a tile speaks for; one that is named itself does so before its words. */
function roomOf({ at, tags }: SheetTile): ReadyMadeRoom | undefined {
  return (
    ROOMS.find(({ outside }) => outside.cells && cellsOf(outside.cells).flat().includes(at)) ??
    ROOMS.find(({ outside }) => outside.tags.some((tag) => tags.includes(tag)))
  )
}

/** The door a room is made for, and where the hero comes out of it. */
export interface RoomDoor {
  /** The id of the door back, where whoever makes the room has one for it. */
  readonly id?: string
  readonly definition: EntityDefinition
  readonly mapId: string
  readonly out: { readonly tile: Tile; readonly facing: DoorFacing }
}

/**
 * The map of a room: its tiles, and a door like the one it is made for that
 * leads back out. That door is what the app lays as a door back, so another
 * choice for the first door takes it along (`wayBackOf`).
 */
export function roomMap(
  { room, stamp }: RoomOffer,
  door: RoomDoor,
  { id, name, slot, layerName }: { id: string; name: string; slot: { x: number; y: number }; layerName: string },
): MapData {
  const [spriteSetId, floorSpriteId] = floorOf(stamp)
  const map = draftMapData(id, name, stamp, slot, layerName, { spriteSetId, floorSpriteId })
  const [layer] = map.layers
  layer.sprites = stamp.piece.layers[0].cells.flatMap((stack, index) =>
    stack.map((tile) => ({ x: index % stamp.columns, y: Math.floor(index / stamp.columns), ...tile })),
  )
  return { ...map, objectPlacements: [doorBack(room, door, layer.id)] }
}

function floorOf({ piece }: PieceStamp): [string, number] {
  const { spriteSetId, spriteId }: TileSprite = piece.layers[0].cells[0][0]
  return [spriteSetId, spriteId]
}

function doorBack(room: ReadyMadeRoom, door: RoomDoor, layerId: string): ObjectPlacement {
  const { definition, mapId, out, id = makePlacementId(room.door.x, room.door.y) } = door
  const components = withDoorTargetComponents(definition.components, {
    type: 'teleport',
    targetMapId: mapId,
    targetTileX: out.tile.x,
    targetTileY: out.tile.y,
    facing: out.facing,
  })
  return { id, layerId, tileX: room.door.x, tileY: room.door.y, inline: { ...definition, id, components } }
}

/** Whether both have the same in them. Where the card of a map lies in World is no work on it. */
export function isSameRoom(one: MapData, other: MapData): boolean {
  return sameJsonValue(contentOf(one), contentOf(other))
}

/** The tiles of a layer are written in another order once the map was open, and a list can be empty that was not there. */
function contentOf({ editorData: _place, layers, objectPlacements = [], ...rest }: MapData): unknown {
  const order = (tile: { x: number; y: number }) => tile.y * 1000 + tile.x
  return {
    ...rest,
    objectPlacements,
    layers: layers.map((layer) => ({
      ...layer,
      sprites: [...(layer.sprites ?? [])].sort((a, b) => order(a) - order(b)),
    })),
  }
}
