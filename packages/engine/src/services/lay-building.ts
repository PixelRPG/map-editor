import type { EventEmitter } from 'excalibur'
import { PaintCellsCommand, type PaintedCell } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { type BuildingInHand, type BuildingStamp, buildingStamp, smallestSize } from '../resource/building.ts'
import { type CellOfPiece, pieceOfSprite, spriteOfPiece } from '../resource/sheet-piece.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { EngineEventMap } from '../types/index.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import { type MapBounds, mapLeft, mapTop } from './map-bounds.ts'
import { copyTileSprite, getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import {
  cellsUnder,
  type Execute,
  fitPiece,
  layPiece,
  MAX_PIECE_SIDE,
  type PieceArea,
  type TilePoint,
} from './map-piece.ts'
import { planTerrainEdit, terrainCatalogForMap } from './terrain-paint.service.ts'
import { floorOnLayer, holesOnLayer, onFloor } from './tile-holes.ts'
import { findTileMapForLayer } from './tile-paint.service.ts'

/** Where a building goes on a map, and what makes room for it. */

/** The building between the corner that stays and the one that is pulled: no bigger than that, and whole on the map. */
export function buildingBetween(
  building: BuildingInHand,
  from: TilePoint,
  to: TilePoint,
  bounds: MapBounds,
): { readonly area: PieceArea; readonly stamp: BuildingStamp } {
  const reach = (a: number, b: number) => Math.min(Math.abs(b - a) + 1, MAX_PIECE_SIDE)
  const wanted = { columns: reach(from.x, to.x), rows: reach(from.y, to.y) }
  const stamp = buildingStamp(building, wanted)
  const { columns, rows } = stamp
  const origin = {
    x: to.x < from.x ? from.x - columns + 1 : from.x,
    y: to.y < from.y ? from.y - rows + 1 : from.y,
  }
  return { area: { ...onMap(origin, stamp, bounds), columns, rows }, stamp }
}

/** The smallest building where a tap is: its top left corner there, or as near as it is whole. */
export function smallestBuildingAt(building: BuildingInHand, at: TilePoint, bounds: MapBounds): PieceArea {
  const size = smallestSize(building.plan)
  return { ...onMap(at, size, bounds), ...size }
}

/** On a map smaller than the building its top left corner counts, and the rest is cut. */
function onMap(at: TilePoint, { columns, rows }: Pick<PieceArea, 'columns' | 'rows'>, bounds: MapBounds): TilePoint {
  const within = (value: number, first: number, size: number, all: number) =>
    Math.max(first, Math.min(value, first + all - size))
  return {
    x: within(at.x, mapLeft(bounds), columns, bounds.columns),
    y: within(at.y, mapTop(bounds), rows, bounds.rows),
  }
}

export interface LayBuildingRequest {
  readonly scene: MapScene
  readonly stamp: BuildingStamp
  readonly origin: TilePoint
  readonly bounds: MapBounds
  readonly events: EventEmitter<EngineEventMap>
}

/** Lay a building as one step, which is the answer; `null` when nothing changed. */
export function layBuilding(request: LayBuildingRequest, execute: Execute): Command | null {
  let step: Command | null = null
  const run = (command: Command, partOf?: Command) => {
    execute(command, partOf ?? step ?? undefined)
    step ??= command
  }
  const room = buildRoomCommand(request)
  if (room) run(room)
  layPiece(request, run)
  return step
}

/**
 * Takes away what would stand in the walls: on every open layer that is not
 * above the hero all that lies there, and with it the whole of a tree or a
 * house that is drawn in one picture, for half a tree is worse than none. What
 * is only behind the ridge stays, and so does the crown of a tree in front.
 */
function buildRoomCommand({ scene, stamp, origin, bounds }: LayBuildingRequest): PaintCellsCommand | null {
  const map = scene.mapResource
  const data = map?.mapData
  const target = data && fitPiece(data, stamp.piece).targets.find(({ plane }) => plane !== 'overlay')
  if (!map || !data || !target) return null
  const walls = cellsUnder(stamp, origin).filter((_, i) => stamp.piece.layers[0].cells[i].length > 0)
  const open = data.layers.filter((layer) => isLayerDataVisible(layer) && !layer.locked)
  const standing = open.filter(({ plane }) => plane !== 'overlay')
  const spritesOn = (layerId: string, { x, y }: TilePoint): readonly TileSprite[] => {
    const editor = findTileMapForLayer(scene, layerId)?.editor
    return editor ? getSpritesAt(editor, x, y, layerId) : []
  }
  const gone = new Map<string, { layerId: string; at: TilePoint; sprites: TileSprite[] }>()
  const take = (layerId: string, at: TilePoint, taken: TileSprite) => {
    const key = JSON.stringify([layerId, at.x, at.y])
    const cell = gone.get(key) ?? { layerId, at, sprites: [...spritesOn(layerId, at)] }
    const index = cell.sprites.findLastIndex((sprite) => isSame(sprite, taken))
    if (index < 0) return
    cell.sprites.splice(index, 1)
    gone.set(key, cell)
  }
  for (const at of walls) {
    for (const { id } of standing) {
      for (const sprite of spritesOn(id, at)) {
        const picture = wholePictureAt(map, at, sprite, (place, part) =>
          open.flatMap((layer) => (spritesOn(layer.id, place).some((one) => isSame(one, part)) ? [layer.id] : [])),
        )
        if (picture) for (const part of picture) take(part.layerId, part.at, part.sprite)
        // What lies on its own layer the walls replace, with the ground under them kept.
        else if (id !== target.layerId) take(id, at, sprite)
      }
    }
  }
  const byLayer = Map.groupBy(gone.values(), ({ layerId }) => layerId)
  const cells = [...byLayer].flatMap(([layerId, changed]) => clearedCells({ scene, map, bounds }, layerId, changed))
  const [first] = cells
  return first ? new PaintCellsCommand({ layerId: first.layerId, label: { verb: 'stamp' }, cells }) : null
}

/** A cell that names its layer. */
type LayerCell = PaintedCell & { readonly layerId: string }

interface PicturePart {
  readonly layerId: string
  readonly at: TilePoint
  readonly sprite: TileSprite
}

/** All tiles of the picture `sprite` is a part of, `null` for a tile by itself or where a part of it is missing. */
function wholePictureAt(
  map: MapResource,
  at: TilePoint,
  { spriteSetId, spriteId }: TileSprite,
  layersWith: (at: TilePoint, sprite: TileSprite) => string[],
): PicturePart[] | null {
  const sheet = map.getSpriteSetResource(spriteSetId)?.data
  const found: CellOfPiece | null = sheet ? pieceOfSprite(sheet, spriteId) : null
  if (!sheet || !found) return null
  const { piece, x: left, y: up } = found
  const parts = Array.from({ length: piece.columns * piece.rows }, (_, i) => {
    const [x, y] = [i % piece.columns, Math.floor(i / piece.columns)]
    const place = { x: at.x - left + x, y: at.y - up + y }
    const sprite = { spriteSetId, spriteId: spriteOfPiece(sheet, piece, x, y) }
    return layersWith(place, sprite).map((layerId) => ({ layerId, at: place, sprite }))
  })
  return parts.every((part) => part.length > 0) ? parts.flat() : null
}

/** The cells of one layer without what was taken, and the edges of the grounds around them closed. */
function clearedCells(
  { scene, map, bounds }: { scene: MapScene; map: MapResource; bounds: MapBounds },
  layerId: string,
  changed: readonly { readonly at: TilePoint; readonly sprites: readonly TileSprite[] }[],
): LayerCell[] {
  const editor = findTileMapForLayer(scene, layerId)?.editor
  if (!editor) return []
  const floor = floorOnLayer(map, layerId)
  const empty = changed.filter(({ sprites }) => sprites.length === 0)
  const kept = changed.filter(({ sprites }) => sprites.length > 0)
  const clear = empty.flatMap(({ at }) =>
    getSpritesAt(editor, at.x, at.y, layerId).map(() => ({ kind: 'clear' as const, x: at.x, y: at.y })),
  )
  const plan = planTerrainEdit({
    editor,
    layerId,
    catalog: terrainCatalogForMap(map),
    bounds,
    hasHoles: holesOnLayer(map, layerId),
    floor,
    intents: clear,
  })
  const planned = new Map(plan.cells.map((cell) => [`${cell.tileX},${cell.tileY}`, { layerId, ...cell }]))
  for (const { at, sprites } of kept) {
    const previousSprites = getSpritesAt(editor, at.x, at.y, layerId).map(copyTileSprite)
    const after = onFloor(sprites.map(copyTileSprite), floor)
    planned.set(`${at.x},${at.y}`, { layerId, tileX: at.x, tileY: at.y, sprites: after, previousSprites })
  }
  return [...planned.values()]
}

const isSame = (a: TileSprite, b: TileSprite) => a.spriteSetId === b.spriteSetId && a.spriteId === b.spriteId
