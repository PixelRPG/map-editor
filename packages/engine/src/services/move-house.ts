/**
 * A house on its way to another place: what of a map is the house, how it comes
 * off and how it is laid down again. Whoever moves it says how a cell is
 * written: into the data of a map, or as a command of the editor.
 */

import { type ArrivalPlace, findArrivals } from '../format/arrivals.ts'
import { type BuildingPlan, drawnSize, NO_TILE, tilesOfBuilding } from '../resource/building.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { NamedBuilding } from '../resource/sheet-building.ts'
import { type CellOfPiece, pieceOfSprite } from '../resource/sheet-piece.ts'
import type { PieceStamp, PieceThing } from '../resource/tile-stamp.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import type { EntityDefinition, LayerPlane, ObjectPlacement } from '../types/data/index.ts'
import { blockedTiles } from './blocked-tiles.ts'
import { type BuildingCell, BuildingFinder } from './find-building.ts'
import { clearedCells, onMap, roomForBuilding } from './lay-building.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import { boundsOf, type MapBounds } from './map-bounds.ts'
import { copyTileSprite, getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import {
  cellsOfPiece,
  editorOfLayer,
  fitPiece,
  isInArea,
  type LayerCell,
  needsRoof,
  type PieceArea,
  type TilePoint,
} from './map-piece.ts'
import { withRoundFrom } from './piece-things.ts'
import { picturesAt } from './tile-surface.ts'

/** A map that is changed by its houses. */
export interface HouseMap {
  /** With its tile maps built. */
  readonly map: MapResource
  /** The buildings that are made of the tiles of a sheet. */
  buildingsOf(spriteSetId: string): readonly NamedBuilding[]
  /** Makes these cells what they are from now on; the next question is asked after it. */
  write(cells: readonly LayerCell[]): void
  /** Gives a map without one a layer above the hero. */
  bringRoof(): void
}

/** A building, or a picture of several tiles: a house in one piece, a tree. */
export interface HouseOnMap {
  /** As its sheet calls a building, with its colours; absent for a picture. */
  readonly name?: string
  readonly plan?: BuildingPlan
  readonly spriteSetId: string
  readonly area: PieceArea
  /** So many of its rows are above the hero. */
  readonly above: number
  readonly cells: readonly BuildingCell[]
}

/** A house that is off its map: its tiles and what was on them, as they stood. */
export interface HouseInHand {
  readonly stamp: PieceStamp & { readonly building?: { readonly plan: BuildingPlan; readonly spriteSetId: string } }
  readonly things: readonly ObjectPlacement[]
}

/** Finds the buildings on a map as it is now, by what one can change, or with `andLocked` by all that is seen. */
export function buildingsOn(
  { map, buildingsOf }: Pick<HouseMap, 'map' | 'buildingsOf'>,
  { andLocked = false } = {},
): BuildingFinder {
  const locked = new Set(map.mapData.layers.flatMap(({ id, locked }) => (locked && !andLocked ? [id] : [])))
  return new BuildingFinder({
    picturesAt: (x, y) => [...picturesAt(map, x, y)].filter(({ layerId }) => !locked.has(layerId)),
    buildingsOf,
  })
}

/** The house at a tile. Of what stands on each other the topmost counts: a tree before a house is a tree. */
export function houseAt(
  on: Pick<HouseMap, 'map' | 'buildingsOf'>,
  { x, y }: TilePoint,
  look: { readonly andLocked?: boolean } = {},
): HouseOnMap | null {
  const finder = buildingsOn(on, look)
  const building = finder.at(x, y)
  const [top] = finder.cellsAt(x, y)
  const picture = top && !building?.cells.includes(top) ? pictureAt(on.map, finder, top) : null
  if (picture) return picture
  return building && { ...building, above: building.plan.above ?? 0 }
}

/**
 * Whether a layer that is locked or hidden has tiles like those of the house where it stands: a roof, or
 * the trunk of a tree. They would stay behind.
 */
export function isPartlyClosed(map: MapResource, { area, plan, cells }: HouseOnMap): boolean {
  const closed = map.mapData.layers.filter((layer) => layer.locked || !isLayerDataVisible(layer))
  const own = new Set(plan && tilesOfBuilding(plan))
  const [first] = cells
  const piece = first && !plan && partOf(map, first)?.piece
  const isLike = ({ spriteSetId, spriteId }: TileSprite) =>
    spriteSetId === first?.spriteSetId &&
    (own.has(spriteId) ||
      (!!piece && pieceOfSprite(map.getSpriteSetResource(spriteSetId)?.data, spriteId)?.piece === piece))
  return closed.some(({ id }) => tilesOf(area).some((tile) => stackOn(map, id, tile).some(isLike)))
}

/** The whole picture `cell` is a part of, with the tiles of it that lie there. */
export function pictureAt(map: MapResource, finder: BuildingFinder, cell: BuildingCell): HouseOnMap | null {
  const found = cell.plane === 'ground' ? null : partOf(map, cell)
  if (!found) return null
  const { columns, rows, above = 0 } = found.piece
  const area = { x: cell.x - found.x, y: cell.y - found.y, columns, rows }
  const cells = tilesOf(area).flatMap(({ x, y }) =>
    finder.cellsAt(x, y).filter((one) => {
      const part = one.plane !== 'ground' && one.spriteSetId === cell.spriteSetId && partOf(map, one)
      return part && part.piece === found.piece && x - part.x === area.x && y - part.y === area.y
    }),
  )
  return { spriteSetId: cell.spriteSetId, area, above, cells }
}

const partOf = (map: MapResource, { spriteSetId, spriteId }: TileSprite): CellOfPiece | null => {
  const sheet = map.getSpriteSetResource(spriteSetId)?.data
  return sheet ? pieceOfSprite(sheet, spriteId) : null
}

/**
 * Takes a house off its map, with what was painted on it and put into it: a shelf on its wall, its
 * door, a table and whoever sits there. What only reaches over it stays, as the top of a tree before
 * it. The ground closes behind it; the things are still in the data, for they go with a command of their own.
 * `strangers` are the ids of those that stood there before the house came, and stay.
 */
export function takeHouse(on: HouseMap, house: HouseOnMap, strangers: ReadonlySet<string> = new Set()): HouseInHand {
  const { map } = on
  const { area, plan, spriteSetId } = house
  const cells = [...new Set([...house.cells, ...paintedOn(on, house)])]
  const layers = map.mapData.layers.map((layer) => ({ ...layer, plane: layer.plane ?? DEFAULT_LAYER_PLANE }))
  const at = ({ x, y }: TilePoint) => (y - area.y) * area.columns + x - area.x
  const placeOf = (layerId: string) => {
    const plane: LayerPlane = layers.find(({ id }) => id === layerId)?.plane ?? DEFAULT_LAYER_PLANE
    const level = layers.filter((one) => one.plane === plane).findIndex(({ id }) => id === layerId)
    return { layerId, plane, level: Math.max(0, level) }
  }
  const own = Map.groupBy(cells, ({ layerId }) => layerId)
  const things = thingsOfHouse(map, house).filter(({ id }) => !strangers.has(id))
  const piece = {
    mapId: map.mapData.id,
    layers: layers.flatMap(({ id }) => {
      const some = own.get(id)
      if (!some) return []
      const stacks: TileSprite[][] = tilesOf(area).map(() => [])
      for (const { x, y } of tilesOf(area)) {
        // In the order they lie in, the lowest first.
        const there = some.filter((one) => one.x === x && one.y === y)
        stacks[at({ x, y })] = stackOn(map, id, { x, y }).filter((sprite) => there.some((one) => isSame(one, sprite)))
      }
      return [{ ...placeOf(id), cells: stacks }]
    }),
    things: things.map(
      (placement): PieceThing => ({
        ...placeOf(placement.layerId),
        x: placement.tileX - area.x,
        y: placement.tileY - area.y,
        placement,
      }),
    ),
  }
  takeCells(on, cells)
  const { columns, rows } = area
  const stamp = { columns, rows, spriteIds: tilesOf(area).map(() => 0), piece }
  return { stamp: plan ? { ...stamp, building: { plan, spriteSetId } } : stamp, things }
}

/**
 * The tile of its door, counted from its top left one: a drawing says where it is, and a house that is one
 * picture has whatever thing leads away from its lowest row.
 */
export function doorwayOf(
  { plan, area }: Pick<HouseOnMap, 'area' | 'plan'>,
  things: readonly ObjectPlacement[],
  library: readonly EntityDefinition[],
): TilePoint | undefined {
  if (plan) return drawnSize(plan, area).door
  const ways = findArrivals({ entityLibrary: [...library] }, [{ id: '', objectPlacements: [...things] }])
  const doors = new Set(ways.map(({ from }) => from?.placementId))
  const door = things.find(({ id, tileY }) => tileY === area.y + area.rows - 1 && doors.has(id))
  return door && { x: door.tileX - area.x, y: area.rows - 1 }
}

/** Which way a house went. */
export interface HouseWay {
  readonly mapId: string
  /** Where it stood. */
  readonly from: Pick<HouseOnMap, 'area' | 'above'>
  /** Where its top left tile is now. */
  readonly to: TilePoint & { readonly mapId: string }
  /** What went along, as it stood. */
  readonly things: readonly ObjectPlacement[]
}

/**
 * Where the ways into a house lead once it stands elsewhere: whoever arrived in it still does, and
 * whoever came out of its door from one of the maps behind it stands before that door again. Made for
 * {@link withArrivals}, of something that is on `onMaps`.
 */
export function waysWith({ mapId, from, to, things }: HouseWay, library: readonly EntityDefinition[]) {
  const { area, above } = from
  const doors = findArrivals({ entityLibrary: [...library] }, [{ id: mapId, objectPlacements: [...things] }]).flatMap(
    (door) => things.filter(({ id }) => id === door.from?.placementId).map((thing) => ({ leadsTo: door.mapId, thing })),
  )
  return (onMaps: readonly string[]) =>
    (at: ArrivalPlace): (ArrivalPlace & { readonly isInside: boolean }) | null => {
      if (at.mapId !== mapId) return null
      const [column, row] = [at.tileX - area.x, at.tileY - area.y]
      const isInside = column >= 0 && row >= above && column < area.columns && row < area.rows
      const isBefore = doors.some(
        ({ leadsTo, thing }) =>
          onMaps.includes(leadsTo) && Math.abs(thing.tileX - at.tileX) + Math.abs(thing.tileY - at.tileY) === 1,
      )
      if (!isInside && !isBefore) return null
      return { mapId: to.mapId, tileX: to.x + column, tileY: to.y + row, isInside }
    }
}

export interface LaidHouse {
  readonly area: PieceArea
  /** The same things with their new places. */
  readonly things: readonly ObjectPlacement[]
}

/** Whether a part of it would be lost there, for a layer is locked or hidden. */
export const isClosedFor = ({ map }: Pick<HouseMap, 'map'>, { stamp }: HouseInHand): boolean =>
  fitPiece(map.mapData, stamp.piece).closed

/**
 * Lays a house down, its top left tile at `to` or as near as it is whole on the map. What would stand
 * in its walls makes room, as for a new one. The map has to have its sheets.
 */
export function layHouse(
  on: HouseMap,
  { stamp }: HouseInHand,
  to: TilePoint,
  library: readonly EntityDefinition[],
): LaidHouse {
  const { map } = on
  const bounds = boundsOf(map.mapData)
  const origin = onMap(to, stamp, bounds)
  on.write(roomForBuilding(map, { stamp, origin, bounds }))
  if (needsRoof(map.mapData, { stamp, origin, bounds })) on.bringRoof()
  on.write(cellsOfPiece(map, { stamp, origin, bounds }))
  const things = fitPiece(map.mapData, stamp.piece).things.map(({ layerId, thing }) => {
    const moved = { ...thing.placement, layerId, tileX: origin.x + thing.x, tileY: origin.y + thing.y }
    return withRoundFrom(thing.placement, moved, map.mapData, library)
  })
  return { area: { ...origin, columns: stamp.columns, rows: stamp.rows }, things }
}

/** Takes exactly these, and nothing of what stands beside them; the ground lies there then. */
export function takeCells(on: HouseMap, cells: readonly BuildingCell[]): void {
  const { map } = on
  const bounds = boundsOf(map.mapData)
  for (const [layerId, some] of Map.groupBy(cells, (one) => one.layerId)) {
    const changed = [...Map.groupBy(some, ({ x, y }) => `${x},${y}`).values()].map((own) => {
      const [{ x, y }] = own
      const sprites = own.reduce<TileSprite[]>(
        (left, one) => {
          const at = left.findLastIndex((sprite) => isSame(sprite, one))
          return at < 0 ? left : left.toSpliced(at, 1)
        },
        stackOn(map, layerId, { x, y }),
      )
      return { at: { x, y }, sprites }
    })
    on.write(clearedCells({ map, bounds }, layerId, changed))
  }
  groundUnder(on, onGround(cells))
}

/** The tiles on which a building stands, without the roof above the hero. */
export function onGround(cells: readonly BuildingCell[]): TilePoint[] {
  const low = cells.filter(({ plane }) => plane !== 'overlay')
  return [...new Map(low.map(({ x, y }) => [`${x},${y}`, { x, y }])).values()]
}

/** A map that names no ground has a hole there now, and gets what lies most around it. */
function groundUnder(on: HouseMap, tiles: readonly TilePoint[]): void {
  const { map } = on
  const grounds = map.mapData.layers.filter(
    (layer) => (layer.plane ?? DEFAULT_LAYER_PLANE) === 'ground' && isLayerDataVisible(layer) && !layer.locked,
  )
  const holes = tiles.filter((tile) => grounds.every(({ id }) => stackOn(map, id, tile).length === 0))
  if (holes.length === 0 || grounds.length === 0) return
  const own = new Set(tiles.map(({ x, y }) => `${x},${y}`))
  const around = tiles
    .flatMap(({ x, y }) => tilesOf({ x: x - 1, y: y - 1, columns: 3, rows: 3 }))
    .filter(({ x, y }) => !own.has(`${x},${y}`))
  const ring = [...new Map(around.map((tile) => [`${tile.x},${tile.y}`, tile])).values()]
  const { columns, rows, origin: { x, y } = { x: 0, y: 0 } }: MapBounds = boundsOf(map.mapData)
  const most = mostOn(on, ring) ?? mostOn(on, tilesOf({ x, y, columns, rows }))
  if (!most) return
  on.write(
    holes.map(({ x: tileX, y: tileY }) => ({
      ...{ layerId: grounds[0].id, tileX, tileY, sprites: [copyTileSprite(most)], previousSprites: [] },
    })),
  )
}

/** The ground most of `tiles` have, walls aside. */
function mostOn(on: HouseMap, tiles: readonly TilePoint[]): TileSprite | undefined {
  const finder = buildingsOn(on)
  const lowest = tiles.flatMap(({ x, y }) => {
    const there = finder.cellsAt(x, y).filter(({ plane }) => plane === 'ground')
    return there.some((one) => finder.kindsOf(one).some((kind) => kind !== 'floor')) ? [] : there.slice(-1)
  })
  const [most] = [...Map.groupBy(lowest, ({ spriteSetId, spriteId }) => `${spriteSetId}#${spriteId}`).values()]
    .toSorted((a, b) => b.length - a.length)
    .map(([{ spriteSetId, spriteId }]) => ({ spriteSetId, spriteId }))
  return most
}

/** What somebody painted on the house: before its walls, on its floor, and in the place of a wall. */
function paintedOn(on: HouseMap, house: HouseOnMap): BuildingCell[] {
  const { map } = on
  const { area, above, cells, plan } = house
  const finder = buildingsOn(on)
  const isOwn = (one: BuildingCell) =>
    cells.some((own) => own.x === one.x && own.y === one.y && own.layerId === one.layerId && isSame(own, one))
  const isIn = (tile: TilePoint) => isInArea(area, tile)
  const wallLayers = new Set(cells.flatMap(({ plane, layerId }) => (plane === 'ground' ? [layerId] : [])))
  const isDrawn = drawnIn(house)
  return tilesOf(area)
    .filter(({ y }) => y >= area.y + above)
    .flatMap((tile) => {
      const there = finder.cellsAt(tile.x, tile.y)
      const standing = there.filter((one) => {
        if (one.plane === 'ground' || isOwn(one)) return false
        const part = partOf(map, one)
        if (!part) return true
        const corner = { x: tile.x - part.x, y: tile.y - part.y }
        return isIn(corner) && isIn({ x: corner.x + part.piece.columns - 1, y: corner.y + part.piece.rows - 1 })
      })
      const ground = there.filter((one) => wallLayers.has(one.layerId))
      const first = ground.findIndex(isOwn)
      // Over its own wall, or a wall of another kind in the place of it. A gap with the meadow in it stays a meadow.
      const isPatch =
        first < 0 &&
        isDrawn(tile) &&
        (plan?.inside !== undefined || blockedTiles(map, [{ tileX: tile.x, tileY: tile.y }]).size > 0)
      return [...standing, ...(first < 0 ? (isPatch ? ground : []) : ground.slice(0, first))]
    })
}

/** Whether the drawing of a building has something at a tile of the map. */
function drawnIn({ plan, area }: HouseOnMap): (tile: TilePoint) => boolean {
  if (!plan) return () => false
  const { across, down } = drawnSize(plan, area)
  return ({ x, y }) => plan.tiles.some((layer) => layer[down[y - area.y]][across[x - area.x]] !== NO_TILE)
}

/** Who and what stands in the house, or hangs on its roof. What is on a locked layer stays. */
export function thingsOfHouse(
  { mapData }: MapResource,
  { area, above }: Pick<HouseOnMap, 'area' | 'above'>,
): ObjectPlacement[] {
  const layers = new Map(mapData.layers.map((layer) => [layer.id, layer]))
  return (mapData.objectPlacements ?? []).filter(({ tileX, tileY, layerId }) => {
    const [column, row, layer] = [tileX - area.x, tileY - area.y, layers.get(layerId)]
    const isIn = column >= 0 && row >= 0 && column < area.columns && row < area.rows
    return isIn && !layer?.locked && (row >= above || layer?.plane === 'overlay')
  })
}

function stackOn(map: MapResource, layerId: string, { x, y }: TilePoint): TileSprite[] {
  const editor = editorOfLayer(map, layerId)
  return editor ? getSpritesAt(editor, x, y, layerId).map(copyTileSprite) : []
}

const isSame = (a: TileSprite, b: TileSprite) => a.spriteSetId === b.spriteSetId && a.spriteId === b.spriteId

const tilesOf = ({ x, y, columns, rows }: PieceArea): TilePoint[] =>
  Array.from({ length: columns * rows }, (_, i) => ({ x: x + (i % columns), y: y + Math.floor(i / columns) }))
