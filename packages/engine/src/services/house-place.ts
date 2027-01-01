import { getComponentData, resolvePlacementDefinition } from '../entity/data-access.ts'
import { isFigure } from '../entity/convert.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { pieceOfSprite } from '../resource/sheet-piece.ts'
import type { EntityDefinition, LayerPlane } from '../types/data/index.ts'
import { blockedTiles, tileKey } from './blocked-tiles.ts'
import { beforeDoor, type BuildingOnMap, roomForBuilding, tilesCovered } from './lay-building.ts'
import { boundsOf, isInBounds } from './map-bounds.ts'
import type { TileSprite } from './map-editor-shadow.service.ts'
import { cellsOfPiece, type TilePoint } from './map-piece.ts'
import { isInTheWay } from './things-on-tiles.ts'

/** What a house would do to the place it is held over. */
export interface HousePlace {
  /** What somebody would miss: walls, and whole pictures like a tree. Nobody minds the grass. */
  readonly gone: readonly (TilePoint & { readonly sprite: TileSprite })[]
  /** The tiles of the signs and chests that would be inside its walls. People step aside, and a garland hangs before it. */
  readonly walledIn: readonly TilePoint[]
  /** Where one comes out of its door, and whether one can stand there. */
  readonly exit: (TilePoint & { readonly isFree: boolean; readonly isInward: boolean }) | null
}

/** By the rules by which it is then laid. `own` are the ids of the things that go along with it. */
export function lookAtPlace(
  map: MapResource,
  library: readonly EntityDefinition[],
  building: BuildingOnMap,
  own: ReadonlySet<string>,
): HousePlace {
  const on = { ...building, bounds: boundsOf(map.mapData) }
  const cells = [...roomForBuilding(map, on), ...cellsOfPiece(map, on)]
  const gone = new Map(
    cells.flatMap(({ tileX: x, tileY: y, sprites, previousSprites }) =>
      previousSprites
        .filter((sprite) => !sprites.some((left) => isSame(left, sprite)) && isMissed(map, sprite))
        .map((sprite) => [`${x},${y} ${sprite.spriteSetId} ${sprite.spriteId}`, { x, y, sprite }] as const),
    ),
  )
  const goneTiles = new Set([...gone.values()].map(({ x, y }) => tileKey(x, y)))
  const overlays = new Set(map.mapData.layers.flatMap(({ id, plane }) => (plane === 'overlay' ? [id] : [])))
  const things = (map.mapData.objectPlacements ?? [])
    .filter(({ id }) => !own.has(id))
    .map(({ tileX: x, tileY: y, ...rest }) => ({
      ...{ x, y, hangs: overlays.has(rest.layerId) },
      thing: resolvePlacementDefinition({ ...rest, tileX: x, tileY: y }, library),
    }))
  // Behind the ridge one can walk.
  const { stamp } = building
  const walls = { ...stamp, piece: { ...stamp.piece, layers: stamp.piece.layers.filter(isBelowHero) } }
  const under = new Set(tilesCovered({ ...building, stamp: walls }).map(({ x, y }) => tileKey(x, y)))
  const stays = (thing: EntityDefinition | null) =>
    !!thing && !isFigure(thing) && getComponentData(thing, 'spawn-point') === undefined
  const exit = beforeDoor(building)
  const isFree = ({ x, y }: TilePoint) =>
    isInBounds(on.bounds, x, y) &&
    (goneTiles.has(tileKey(x, y)) || blockedTiles(map, [{ tileX: x, tileY: y }]).get(tileKey(x, y)) !== 'whole') &&
    !things.some((one) => one.x === x && one.y === y && isInTheWay(one.thing))
  return {
    gone: [...gone.values()],
    walledIn: things.flatMap(({ x, y, hangs, thing }) =>
      !hangs && under.has(tileKey(x, y)) && stays(thing) ? [{ x, y }] : [],
    ),
    exit: exit && { ...exit, isFree: isFree(exit), isInward: building.stamp.building?.plan.inside !== undefined },
  }
}

const isBelowHero = ({ plane }: { readonly plane: LayerPlane }) => plane !== 'overlay'

function isMissed(map: MapResource, { spriteSetId, spriteId, solid }: TileSprite): boolean {
  const sheet = map.getSpriteSetResource(spriteSetId)?.data
  if (pieceOfSprite(sheet, spriteId)) return true
  return solid ?? sheet?.sprites.find(({ id }) => id === spriteId)?.solid ?? false
}

const isSame = (a: TileSprite, b: TileSprite) => a.spriteSetId === b.spriteSetId && a.spriteId === b.spriteId
