import type { EventEmitter } from 'excalibur'
import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import { PaintCellsCommand } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { type BuildingInHand, type BuildingStamp, buildingStamp, smallestSize } from '../resource/building.ts'
import { type CellOfPiece, pieceOfSprite, spriteOfPiece } from '../resource/sheet-piece.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { EngineEventMap } from '../types/index.ts'
import { getComponentData, resolvePlacementDefinition } from '../entity/data-access.ts'
import { isFigure } from '../entity/convert.ts'
import type { PieceStamp } from '../resource/tile-stamp.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { freeArrival } from './free-arrival.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import { type MapBounds, mapLeft, mapTop } from './map-bounds.ts'
import { tileKey } from './blocked-tiles.ts'
import { copyTileSprite, getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import {
  bringRoof,
  cellsUnder,
  editorOfLayer,
  type Execute,
  fitPiece,
  type LayerCell,
  layPiece,
  MAX_PIECE_SIDE,
  type PieceArea,
  type TilePoint,
} from './map-piece.ts'
import { planTerrainEdit, terrainCatalogForMap } from './terrain-paint.service.ts'
import { floorOnLayer, holesOnLayer, onFloor } from './tile-holes.ts'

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
export function onMap(
  at: TilePoint,
  { columns, rows }: Pick<PieceArea, 'columns' | 'rows'>,
  bounds: MapBounds,
): TilePoint {
  const within = (value: number, first: number, size: number, all: number) =>
    Math.max(first, Math.min(value, first + all - size))
  return {
    x: within(at.x, mapLeft(bounds), columns, bounds.columns),
    y: within(at.y, mapTop(bounds), rows, bounds.rows),
  }
}

/** A building and where its top left corner goes; also one that was taken off a map as it stood there. */
export interface BuildingOnMap {
  readonly stamp: PieceStamp & Partial<Pick<BuildingStamp, 'building' | 'doorway'>>
  readonly origin: TilePoint
}

export interface LayBuildingRequest extends BuildingOnMap {
  readonly scene: MapScene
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
  const { mapResource: map, entityLibrary } = request.scene
  if (!map?.mapData) return null
  // First of all: without its ridge it is no house, and what makes room for it stays then.
  if (!bringRoof(request, run)) return null
  const cells = roomForBuilding(map, request)
  const [first] = cells
  if (first) run(new PaintCellsCommand({ layerId: first.layerId, label: { verb: 'stamp' }, cells }))
  layPiece(request, run)
  for (const { placement, to } of whoStepsAside(map, entityLibrary, request)) {
    const moved = { ...placement, tileX: to.x, tileY: to.y }
    run(new PlaceObjectCommand({ placement: moved, replaced: placement }))
  }
  return step
}

/** The tiles that show a part of the building, its ridge too, but not the floor somebody can stand on inside. */
export function tilesCovered({ stamp, origin }: BuildingOnMap): TilePoint[] {
  // Inside, a tile with the floor and nothing on it has one picture.
  const least = stamp.building?.plan.inside ? 1 : 0
  return cellsUnder(stamp, origin).filter((_, i) => stamp.piece.layers.some(({ cells }) => cells[i].length > least))
}

/** The tile before the door of a building, or in a room the one inside it: where one comes out. */
export function beforeDoor({ stamp, origin }: BuildingOnMap): TilePoint | null {
  const { doorway, building } = stamp
  return doorway ? { x: origin.x + doorway.x, y: origin.y + doorway.y + (building?.plan.inside ? -1 : 1) } : null
}

/**
 * Who stood where a building stands on `map` by now, and where they go, each to a tile of their own: a
 * start to the one before its door, in a room to the one inside it, and everybody else to the nearest
 * free one, but not before the door, where they would be in the way. Inside a wall nobody gets out, and
 * behind the ridge nobody sees them. A locked layer keeps whoever is on it, and the stops of a round stay.
 * `own` are the ids of the things that came with it, and stay in it.
 */
export function whoStepsAside(
  map: MapResource,
  library: readonly EntityDefinition[],
  building: BuildingOnMap,
  own: ReadonlySet<string> = new Set(),
): { readonly placement: ObjectPlacement; readonly to: TilePoint; readonly isStart: boolean }[] {
  const before = beforeDoor(building)
  const tiles = tilesCovered(building)
  const under = new Set(tiles.map(({ x, y }) => tileKey(x, y)))
  const locked = new Set(map.mapData.layers.flatMap(({ id, locked }) => (locked ? [id] : [])))
  const isUnder = ({ id, tileX, tileY, layerId }: ObjectPlacement) =>
    under.has(tileKey(tileX, tileY)) && !locked.has(layerId) && !own.has(id)
  const all = (map.mapData.objectPlacements ?? []).flatMap((placement) => {
    const thing = resolvePlacementDefinition(placement, library)
    const isStart = !!thing && getComponentData(thing, 'spawn-point') !== undefined
    return thing && (isStart || isFigure(thing)) ? [{ placement, isStart }] : []
  })
  const starts = all.filter(({ isStart }) => isStart)
  const taken = [
    ...tiles,
    ...starts.flatMap(({ placement }) => (isUnder(placement) ? [] : { x: placement.tileX, y: placement.tileY })),
  ]
  const aside = (one: (typeof all)[number], wanted: TilePoint, others: readonly TilePoint[] = []) => {
    const to = freeArrival(map, library, wanted, { without: one.placement.id, taken: [...taken, ...others] })
    taken.push(to)
    return { ...one, to }
  }
  const ownTile = ({ tileX: x, tileY: y }: ObjectPlacement): TilePoint => ({ x, y })
  const covered = all.filter(({ placement }) => isUnder(placement))
  return [
    ...covered.filter(({ isStart }) => isStart).map((one) => aside(one, before ?? ownTile(one.placement))),
    ...covered
      .filter(({ isStart }) => !isStart)
      .map((one) => aside(one, ownTile(one.placement), before ? [before] : [])),
  ]
}

/**
 * Takes away what would stand in the walls, or on the floor of a room: on every open layer that is not
 * above the hero all that lies there, and with it the whole of a tree or a
 * house that is drawn in one picture, for half a tree is worse than none. What
 * is only behind the ridge stays, and so does the crown of a tree in front.
 */
export function roomForBuilding(
  map: MapResource,
  { stamp, origin, bounds }: BuildingOnMap & { readonly bounds: MapBounds },
): LayerCell[] {
  const data = map.mapData
  const target = fitPiece(data, stamp.piece).targets.find(({ plane }) => plane !== 'overlay')
  if (!target) return []
  const walls = stamp.piece.layers.filter(({ plane }) => plane !== 'overlay')
  const covered = cellsUnder(stamp, origin).filter((_, i) => walls.some(({ cells }) => cells[i].length > 0))
  const open = data.layers.filter((layer) => isLayerDataVisible(layer) && !layer.locked)
  // A picture of several tiles stands on its ground, and that stays.
  const isPicture = target.plane !== 'ground'
  const standing = open.filter(
    ({ plane }) => plane !== 'overlay' && !(isPicture && (plane ?? DEFAULT_LAYER_PLANE) === 'ground'),
  )
  const spritesOn = (layerId: string, { x, y }: TilePoint): readonly TileSprite[] => {
    const editor = editorOfLayer(map, layerId)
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
  for (const at of covered) {
    for (const { id } of standing) {
      for (const sprite of spritesOn(id, at)) {
        const picture = wholePictureAt(map, at, sprite, (place, part) =>
          open.flatMap((layer) => (spritesOn(layer.id, place).some((one) => isSame(one, part)) ? [layer.id] : [])),
        )
        if (picture) for (const part of picture) take(part.layerId, part.at, part.sprite)
        // What lies on its own layer the walls replace, with the ground under them kept.
        else if (isPicture || id !== target.layerId) take(id, at, sprite)
      }
    }
  }
  const byLayer = Map.groupBy(gone.values(), ({ layerId }) => layerId)
  return [...byLayer].flatMap(([layerId, changed]) => clearedCells({ map, bounds }, layerId, changed))
}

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
export function clearedCells(
  { map, bounds }: { map: MapResource; bounds: MapBounds },
  layerId: string,
  changed: readonly { readonly at: TilePoint; readonly sprites: readonly TileSprite[] }[],
): LayerCell[] {
  const editor = editorOfLayer(map, layerId)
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
