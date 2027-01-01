import type { EventEmitter } from 'excalibur'
import { AddLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { PaintCellsCommand, type PaintedCell } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TerrainBounds } from '../resource/terrain.ts'
import {
  isPieceStamp,
  type MapPiece,
  patternIndex,
  type PieceLayer,
  type PieceStamp,
  type PieceThing,
  type TileStamp,
} from '../resource/tile-stamp.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { MapData } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE, LAYER_PLANES, type LayerData, type LayerPlane } from '../types/data/LayerData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { isInBounds } from './map-bounds.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import { copyTileSprite, getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import { layerById } from './map-lookup.ts'
import { thingCommands, thingsToTake } from './piece-things.ts'
import { findTileIdForSpriteInfo } from './sprite-info.resolver.ts'
import { planTerrainEdit, terrainCatalogForMap } from './terrain-paint.service.ts'
import { buildPatternFillCommand, resolvePatternFillRegion } from './tile-fill.service.ts'
import { floorOnLayer, holesOnLayer } from './tile-holes.ts'
import { tallPiece } from './tall-piece.ts'
import { findTileMapForLayer } from './tile-paint.service.ts'

/**
 * Taking a piece of the map into the hand and laying it down again: which
 * tiles are in it, and which layer of the map in front gets which part.
 */

/**
 * The most tiles a piece has in each direction. Measured on a map with three
 * layers: at 32 it is laid in 40 ms and the preview leaves 60 frames a second,
 * at 64 it is 170 ms and about 40 frames.
 */
export const MAX_PIECE_SIDE = 32

export interface TilePoint {
  readonly x: number
  readonly y: number
}

export interface PieceArea extends TilePoint {
  readonly columns: number
  readonly rows: number
}

/** Whether a tile is one of `area`. */
export const isInArea = ({ x: left, y: top, columns, rows }: PieceArea, { x, y }: TilePoint): boolean =>
  x >= left && y >= top && x < left + columns && y < top + rows

/** The frame from `from` to `to`, both in it, which ends early where it would get too big. */
export function pieceAreaBetween(from: TilePoint, to: TilePoint): PieceArea {
  const most = MAX_PIECE_SIDE - 1
  const reach = (a: number, b: number) => Math.max(-most, Math.min(b - a, most))
  const across = reach(from.x, to.x)
  const down = reach(from.y, to.y)
  return {
    x: Math.min(from.x, from.x + across),
    y: Math.min(from.y, from.y + down),
    columns: Math.abs(across) + 1,
    rows: Math.abs(down) + 1,
  }
}

export interface TakenPiece {
  /** `null` when no open layer has a tile in the frame. */
  readonly stamp: TileStamp | null
  /** How many signs, doors and people are in it. */
  readonly things: number
}

/** What lies in `area` on every layer that is shown and not locked. */
export function takePiece(scene: MapScene, area: PieceArea): TakenPiece {
  const map = scene.mapResource
  const data = map?.mapData
  if (!map || !data) return { stamp: null, things: 0 }
  const inside = (x: number, y: number) =>
    x >= area.x && y >= area.y && x < area.x + area.columns && y < area.y + area.rows
  const standing = thingsToTake(scene).filter(({ tileX, tileY }) => inside(tileX, tileY))
  const things = LAYER_PLANES.flatMap((plane) =>
    layersOn(data, plane).flatMap((layer, level) =>
      standing
        .filter(({ layerId }) => layerId === layer.id && isOpen(layer))
        .map((placement): PieceThing => {
          const [x, y] = [placement.tileX - area.x, placement.tileY - area.y]
          return { layerId: layer.id, plane, level, x, y, placement: structuredClone(placement) }
        }),
    ),
  )
  const layers = LAYER_PLANES.flatMap((plane) =>
    layersOn(data, plane).flatMap((layer, level): PieceLayer[] => {
      const editor = isOpen(layer) ? findTileMapForLayer(scene, layer.id)?.editor : null
      const cells = editor ? cellsIn(editor, layer.id, area) : []
      return cells.some((cell) => cell.length > 0) ? [{ layerId: layer.id, plane, level, cells }] : []
    }),
  )
  if (layers.length === 0 && things.length === 0) return { stamp: null, things: 0 }
  const piece = { mapId: data.id, layers, ...(things.length > 0 ? { things } : {}) }
  return { stamp: seenOn(map, piece, area), things: things.length }
}

/** `stamp` with the global ids its tiles have on `map`; one that is no piece stays as it is. */
export function stampOnMap(map: MapResource, stamp: TileStamp): TileStamp {
  return stamp.piece ? { ...stamp, ...seenOn(map, stamp.piece, stamp) } : stamp
}

function seenOn(map: MapResource, piece: MapPiece, { columns, rows }: { columns: number; rows: number }): TileStamp {
  const spriteIds = Array.from({ length: columns * rows }, (_, index) => {
    const top = piece.layers.flatMap(({ cells }) => cells[index] ?? []).at(-1)
    return top ? (findTileIdForSpriteInfo(map, top.spriteSetId, top.spriteId) ?? 0) : 0
  })
  return { columns, rows, spriteIds, piece }
}

function cellsIn(editor: MapEditorComponent, layerId: string, area: PieceArea): TileSprite[][] {
  return Array.from({ length: area.columns * area.rows }, (_, index) => {
    const x = area.x + (index % area.columns)
    const y = area.y + Math.floor(index / area.columns)
    return getSpritesAt(editor, x, y, layerId).map(copyTileSprite)
  })
}

function layersOn({ layers }: MapData, plane: LayerPlane): LayerData[] {
  return layers.filter((layer) => (layer.plane ?? DEFAULT_LAYER_PLANE) === plane)
}

function isOpen(layer: LayerData): boolean {
  return isLayerDataVisible(layer) && !layer.locked
}

/** One layer of the map in front, and what of the piece goes there, the lowest first. */
export interface PieceTarget {
  readonly layerId: string
  readonly plane: LayerPlane
  readonly parts: readonly PieceLayer[]
}

export interface PieceFit {
  readonly targets: readonly PieceTarget[]
  /** The things of the piece, each with the layer it goes to. */
  readonly things: readonly { readonly layerId: string; readonly thing: PieceThing }[]
  /** Whether a part is left out because its layer here is locked or hidden. */
  readonly closed: boolean
}

/** Where else a part goes on a map without its plane, the nearest first. */
const NEAREST: Readonly<Record<LayerPlane, readonly LayerPlane[]>> = {
  ground: ['hero', 'overlay'],
  hero: ['ground', 'overlay'],
  overlay: ['hero', 'ground'],
}

type PartPlace = Pick<PieceLayer, 'layerId' | 'plane' | 'level'>

/** The layer of `data` a part of the piece belongs on. */
function layerFor(data: MapData, piece: MapPiece, part: PartPlace): LayerData | undefined {
  const own = piece.mapId === data.id ? layerById(data, part.layerId) : undefined
  if (own) return own
  const same = layersOn(data, part.plane)
  if (same.length > 0) return same[Math.min(part.level, same.length - 1)]
  for (const plane of NEAREST[part.plane]) {
    const others = layersOn(data, plane)
    // As near to its own depth as this plane gets.
    if (others.length > 0)
      return LAYER_PLANES.indexOf(plane) < LAYER_PLANES.indexOf(part.plane) ? others.at(-1) : others[0]
  }
  return undefined
}

/** Which layer of `data` gets which part of `piece`. */
export function fitPiece(data: MapData, piece: MapPiece): PieceFit {
  const parts = new Map<LayerData, PieceLayer[]>()
  let closed = false
  /** The layer `part` is laid on, or `null` where it is left out. */
  const openLayerFor = (part: PartPlace) => {
    const layer = layerFor(data, piece, part)
    if (!layer) return null
    if (!isOpen(layer)) {
      closed = true
      return null
    }
    return layer
  }
  for (const part of piece.layers) {
    const layer = openLayerFor(part)
    if (layer) parts.set(layer, [...(parts.get(layer) ?? []), part])
  }
  const things = (piece.things ?? []).flatMap((thing) => {
    const layer = openLayerFor(thing)
    return layer ? [{ layerId: layer.id, thing }] : []
  })
  const targets = LAYER_PLANES.flatMap((plane) => layersOn(data, plane)).flatMap((layer): PieceTarget[] => {
    const own = parts.get(layer)
    return own ? [{ layerId: layer.id, plane: layer.plane ?? DEFAULT_LAYER_PLANE, parts: own }] : []
  })
  return { targets, things, closed }
}

/** The tiles `target` gets at one cell of the piece, the lowest first. */
export function stackAt({ parts }: PieceTarget, index: number): TileSprite[] {
  return parts.flatMap(({ cells }) => cells[index] ?? [])
}

/** The sheets of the piece that `data` does not name yet. */
function sheetsMissing(data: MapData, targets: readonly PieceTarget[]): string[] {
  const known = new Set((data.spriteSets ?? []).map(({ id }) => id))
  const used = targets.flatMap(({ parts }) => parts.flatMap(({ cells }) => cells.flat()))
  return [...new Set(used.map(({ spriteSetId }) => spriteSetId))].filter((id) => !known.has(id))
}

/** The cells one copy of `stamp` covers, row by row. */
export function cellsUnder({ columns, rows }: PieceStamp, origin: TilePoint): TilePoint[] {
  return Array.from({ length: columns * rows }, (_, index) => ({
    x: origin.x + (index % columns),
    y: origin.y + Math.floor(index / columns),
  }))
}

/** A piece and where it goes. */
export interface PieceOnMap {
  readonly stamp: PieceStamp
  /** Where the top left cell of the piece lands. */
  readonly origin: TilePoint
  /** The cells to fill with the piece, over and over; absent = it is laid once. */
  readonly region?: readonly TilePoint[]
  readonly bounds?: TerrainBounds
}

export interface LayPieceRequest extends PieceOnMap {
  readonly scene: MapScene
  readonly events: EventEmitter<EngineEventMap>
}

/** A cell that names its layer. */
export type LayerCell = PaintedCell & { readonly layerId: string }

/** Does a command, as a part of the step of `partOf` where that is given. */
export type Execute = (command: Command, partOf?: Command) => void

/**
 * Lay a piece as one step: its things, and a layer it needs, belong to the step
 * of its tiles. A `region` is filled with its tiles alone. Answers the command
 * of the tiles, or of the first thing; `null` when there was nothing to change.
 */
export function layPiece(request: LayPieceRequest, execute: Execute): Command | null {
  const { scene, stamp, origin, region, events } = request
  const map = scene.mapResource?.mapData
  if (!map || !bringSheets(request)) return null
  let step: Command | undefined
  const run = (command: Command) => {
    execute(command, step)
    step ??= command
  }
  if (!bringRoof(request, run)) return null
  const tiles = buildPieceCommand(request)
  const things = region ? [] : thingCommands(scene, fitPiece(map, stamp.piece).things, origin)
  const commands = [...(tiles ? [tiles] : []), ...things]
  for (const command of commands) run(command)
  return commands[0] ?? null
}

/** Whether the map has the layer above the hero the piece needs, now or already. In a run with friends it has to wait. */
export function bringRoof(request: LayPieceRequest, execute: Execute): boolean {
  const map = request.scene.mapResource?.mapData
  if (!map) return false
  if (!needsRoof(map, request)) return true
  execute(new AddLayerCommand({ layer: newLayer(map, 'overlay', request.events) }))
  return !needsRoof(map, request)
}

/**
 * Whether something of the piece belongs above the hero and the map has no
 * layer there. It gets one: lying below them a roof would be a floor. At the
 * other heights the layer beside it looks the same.
 */
export function needsRoof(map: MapData, { stamp, origin, region, bounds }: PieceOnMap): boolean {
  if (layersOn(map, 'overlay').length > 0) return false
  const isOnMap = ({ x, y }: TilePoint) => !bounds || isInBounds(bounds, x, y)
  const roofs = stamp.piece.layers.filter(({ plane }) => plane === 'overlay')
  if (
    (region ?? cellsUnder(stamp, origin)).some(
      (at) => isOnMap(at) && roofs.some(({ cells }) => (cells[patternIndex(stamp, origin, at)] ?? []).length > 0),
    )
  )
    return true
  const things = region ? [] : (stamp.piece.things ?? [])
  return things.some(({ plane, x, y }) => plane === 'overlay' && isOnMap({ x: origin.x + x, y: origin.y + y }))
}

/** A layer for `plane`, called what the host calls it. */
function newLayer({ id: mapId, layers }: MapData, plane: LayerPlane, events: LayPieceRequest['events']): LayerData {
  let layer: LayerData = {
    id: `${plane}-${Math.random().toString(36).slice(2, 10)}`,
    name: plane,
    visible: true,
    plane,
  }
  events.emit(EngineEvent.LAYER_WANTED, { mapId, plane, use: (named) => (layer = named) })
  return layers.some(({ id }) => id === layer.id) ? { ...layer, id: `${layer.id}-${layers.length}` } : layer
}

/** Whether the map has all sheets of the piece. The host is asked for those that are missing. */
function bringSheets({ scene, stamp, events }: LayPieceRequest): boolean {
  const map = scene.mapResource
  if (!map?.mapData) return false
  const { targets } = fitPiece(map.mapData, stamp.piece)
  const wanted = sheetsMissing(map.mapData, targets)
  if (wanted.length === 0) return true
  events.emit(EngineEvent.PIECE_SHEETS_WANTED, { mapId: map.mapData.id, spriteSetIds: wanted })
  map.takeSpriteSets()
  if (sheetsMissing(map.mapData, targets).length === 0) return true
  events.emit(EngineEvent.PIECE_LAID, { mapId: map.mapData.id, closed: false, sheetGone: true })
  return false
}

/**
 * The one command that lays the tiles of a piece, `null` when it changes nothing. A sheet
 * this map does not have is asked for first; when the host cannot bring it,
 * nothing is laid, because half a house is worse than none.
 */
export function buildPieceCommand(request: LayPieceRequest): PaintCellsCommand | null {
  const { scene, stamp, region, events } = request
  const map = scene.mapResource
  if (!map?.mapData || !bringSheets(request)) return null
  const { closed } = fitPiece(map.mapData, stamp.piece)
  const cells = cellsOfPiece(map, request)
  events.emit(EngineEvent.PIECE_LAID, { mapId: map.mapData.id, closed, sheetGone: false })
  const layerId = cells[0]?.layerId
  return layerId ? new PaintCellsCommand({ layerId, label: { verb: region ? 'fill' : 'stamp' }, cells }) : null
}

/** What the cells of `map` are once the tiles of a piece lie there. Its sheets have to be on the map, and its layers open to be changed. */
export function cellsOfPiece(map: MapResource, { stamp, origin, region, bounds }: PieceOnMap): LayerCell[] {
  const { targets } = fitPiece(map.mapData, stamp.piece)
  const catalog = terrainCatalogForMap(map)
  const where: readonly TilePoint[] = region ?? cellsUnder(stamp, origin)
  return targets.flatMap((target): LayerCell[] => {
    const { layerId } = target
    const editor = editorOfLayer(map, layerId)
    if (!editor) return []
    const intents = where
      .map(({ x, y }) => ({
        kind: 'stack' as const,
        x,
        y,
        sprites: stackAt(target, patternIndex(stamp, origin, { x, y })),
      }))
      .filter(({ sprites }) => sprites.length > 0)
    const plan = planTerrainEdit({
      editor,
      layerId,
      catalog,
      bounds,
      hasHoles: holesOnLayer(map, layerId),
      floor: floorOnLayer(map, layerId),
      intents,
    })
    return plan.cells.map((cell) => ({ layerId, ...cell }))
  })
}

/** What lies on the plane of a layer, of a map whose tile maps are built. */
export const editorOfLayer = (map: MapResource, layerId: string): MapEditorComponent | undefined =>
  map.getTileMapForLayer(layerId)?.get(MapEditorComponent)

export interface PatternFillRequest {
  readonly scene: MapScene
  /** The layer that was clicked: it says how far the region goes. */
  readonly editor: MapEditorComponent
  readonly layerId: string
  readonly origin: TilePoint
  readonly bounds: TerrainBounds
  readonly stamp: TileStamp
  readonly events: EventEmitter<EngineEventMap>
}

/**
 * The bucket with a piece or a block of the sheet in the hand: it repeats over
 * the clicked region. Of a tree only whole ones fit; a crown without a trunk
 * would hang in the air.
 */
export function fillWithPattern(request: PatternFillRequest, execute: Execute): Command | null {
  const { scene, editor, layerId, origin, bounds, stamp, events } = request
  const map = scene.mapResource
  if (!map) return null
  const at = { editor, bounds, layerId, originX: origin.x, originY: origin.y }
  const tall = isPieceStamp(stamp) ? null : tallPiece(map, stamp, layerId)
  const piece = isPieceStamp(stamp) ? stamp : tall
  if (!piece) {
    const command = buildPatternFillCommand({ ...at, mapResource: map, stamp })
    if (command) execute(command)
    return command
  }
  const cells = resolvePatternFillRegion(editor, bounds, layerId, origin.x, origin.y)
  const region = tall ? wholeCopies(tall, origin, cells) : cells
  return region.length > 0 ? layPiece({ scene, stamp: piece, origin, region, bounds, events }, execute) : null
}

/** The cells of `region` where a whole copy fits, when the piece repeats from `origin`. */
function wholeCopies(piece: PieceStamp, origin: TilePoint, region: readonly TilePoint[]): TilePoint[] {
  const copyOf = ({ x, y }: TilePoint) =>
    `${Math.floor((x - origin.x) / piece.columns)},${Math.floor((y - origin.y) / piece.rows)}`
  const copies = Map.groupBy(region, copyOf)
  return region.filter((cell) => copies.get(copyOf(cell))?.length === piece.columns * piece.rows)
}
