import {
  blockedTiles,
  type BuildingCell,
  BuildingFinder,
  type BuildingStamp,
  boundsOf,
  cellsOfPiece,
  copyTileSprite,
  drawnSize,
  DEFAULT_LAYER_PLANE,
  floorOnLayer,
  getSpritesAt,
  holesOnLayer,
  isBareFloor,
  isInBounds,
  isLayerDataVisible,
  type FoundBuilding,
  type LayerCell,
  type LayerData,
  type LayerPlane,
  type MapData,
  MapEditorComponent,
  MapResource,
  needsRoof,
  onFloor,
  pieceOfSprite,
  picturesAt,
  planTerrainEdit,
  roomForBuilding,
  sameJsonValue,
  setSpritesAt,
  type SheetPiece,
  spriteOfPiece,
  type SpriteSetResource,
  type TerrainAddress,
  terrainCatalogForMap,
  terrainFootprintCells,
  type TerrainPaintIntent,
  type TileSprite,
} from '@pixelrpg/engine'
import { namesInPiece } from '@pixelrpg/engine/stage'

import { plansOf } from './palette.ts'
import { coversAll, saysWall } from './walls.ts'
import { groupsOf } from './written-map.ts'

export interface Tile {
  readonly x: number
  readonly y: number
}
export type Sheets = ReadonlyMap<string, SpriteSetResource>

/** Something one can paint with. */
export type Paint =
  /** A ground whose edges join: a path, a pond. */
  | { readonly kind: 'terrain'; readonly name: string; readonly terrain: TerrainAddress }
  /** One tile. */
  | { readonly kind: 'tile'; readonly name: string; readonly sprite: TileSprite; readonly isAnyOfTheName: boolean }
  /** A picture of several tiles: a tree, a house. */
  | { readonly kind: 'piece'; readonly name: string; readonly spriteSetId: string; readonly piece: SheetPiece }
  /** A building in the size of its stamp: a name alone is the smallest one. */
  | { readonly kind: 'building'; readonly name: string; readonly stamp: BuildingStamp }
  /** Takes away what stands there. */
  | { readonly kind: 'nothing'; readonly name: string }

export const isOnMap = (map: MapData, { x, y }: Tile): boolean => isInBounds(boundsOf(map), x, y)
export const tileName = ({ x, y }: Tile): string => `${x},${y}`
const NEW_LAYERS = {
  hero: { id: 'layer_on_wall', name: 'On the wall' },
  overlay: { id: 'layer_above', name: 'Above' },
} as const
const numbered = (word: string, between: string, i: number) => (i > 1 ? `${word}${between}${i}` : word)
export const planeOf = ({ plane }: LayerData): LayerPlane => plane ?? DEFAULT_LAYER_PLANE

/** `map` with its sheets, to be asked for its walls and changed on its data. Nobody sees it. */
export function mapOnData(map: MapData, sheets: Sheets): MapResource {
  const resource = new MapResource('', { headless: true, mapData: map, preloadedSpriteSets: new Map(sheets) })
  resource.useData(map)
  return resource
}

/** One tile of a picture of several, and where it goes. */
interface PiecePart extends Tile {
  readonly sprite: TileSprite
  readonly isCrown: boolean
}

const isSamePicture = (a: TileSprite, b: TileSprite): boolean =>
  a.spriteSetId === b.spriteSetId && a.spriteId === b.spriteId

/** A tile with the door of something that is gone. */
export interface Doorway extends Tile {
  /** What had it, where that is a picture with a name. */
  readonly of?: string
}

/** The tiles on which a building stands, without the roof above the hero. */
export const onGround = (cells: readonly BuildingCell[]): Tile[] => {
  const low = cells.filter(({ plane }) => plane !== 'overlay')
  return [...new Map(low.map(({ x, y }) => [tileName({ x, y }), { x, y }])).values()]
}

const tilesOf = ({ columns, rows, origin: { x, y } = { x: 0, y: 0 } }: ReturnType<typeof boundsOf>): Tile[] =>
  Array.from({ length: columns * rows }, (_, i) => ({ x: x + (i % columns), y: y + Math.floor(i / columns) }))

/**
 * A map one paints on by what a thing is, not by layers: which one gets it
 * follows from the map and from the picture, as somebody would choose it in the
 * maker. Edges and floors are up to the planner of the engine. {@link done} writes it into the data.
 */
export class MapCanvas {
  readonly resource: MapResource
  /**
   * Where a door is the door of a house that was taken: in its walls, of a room, which has things inside,
   * only in the doorway, and of a house that is one picture at the foot of it.
   */
  readonly doorways: Doorway[] = []

  constructor(
    readonly map: MapData,
    sheets: Sheets,
    /** What the id of a new layer gets behind it in a shared game. */
    private readonly mark = '',
  ) {
    this.resource = mapOnData(map, sheets)
    this.resource.openForData()
  }

  done(): void {
    this.resource.releaseTileMaps()
  }

  isOnMap(tile: Tile): boolean {
    return isOnMap(this.map, tile)
  }

  /** Paints all of `tiles`; of a picture of several tiles and of a building each of them is its top left one. */
  paint(paint: Paint, tiles: readonly Tile[]): void {
    if (paint.kind === 'building') for (const tile of tiles) this.layBuilding(paint.stamp, tile)
    else if (paint.kind === 'piece') for (const tile of tiles) this.layPiece(paint, tile)
    else if (paint.kind === 'nothing') for (const group of groupsOf(tiles)) this.takeAll(group)
    else {
      const layer = this.layerFor(paint)
      if (planeOf(layer) === 'ground') this.layGround(paint, layer, tiles)
      else this.layThing(paint, layer, tiles)
    }
  }

  /** The tiles of `layer` at a place, the lowest first. */
  spritesOn(layer: LayerData, { x, y }: Tile): TileSprite[] {
    const editor = this.editorOf(layer)
    return editor ? getSpritesAt(editor, x, y, layer.id).map(copyTileSprite) : []
  }

  /** The layers one can see and that nobody locked, the lowest first. */
  open(...planes: readonly LayerPlane[]): LayerData[] {
    return this.map.layers.filter(
      (layer) => planes.includes(planeOf(layer)) && isLayerDataVisible(layer) && !layer.locked,
    )
  }

  /** Whether one sees something through a picture of several tiles: a tree and no wall. */
  isSeenThrough({ spriteSetId, piece }: Paint & { kind: 'piece' }): boolean {
    const resource = this.resource.getSpriteSetResource(spriteSetId)
    const data = resource?.data
    return Boolean(data) && !coversAll({ data, hasHoles: (id) => resource?.hasHoles(id) === true }, piece)
  }

  /** How many tiles that are `paint` already lie on a layer. */
  countOn(layer: LayerData, isIt: (sprite: TileSprite) => boolean): number {
    const editor = this.editorOf(layer)
    const all = editor ? Object.values(editor.sprites).flat() : []
    return all.filter((sprite) => sprite.layerId === layer.id && isIt(sprite)).length
  }

  private editorOf(layer: LayerData): MapEditorComponent | undefined {
    return this.resource.getTileMapForLayer(layer.id)?.get(MapEditorComponent)
  }

  private dataOf(spriteSetId: string) {
    return this.resource.getSpriteSetResource(spriteSetId)?.data
  }

  /** Whether a tile is what `paint` would put there: any of its pictures, for a meadow has several. */
  private isIt(paint: Paint): (sprite: TileSprite) => boolean {
    const catalog = terrainCatalogForMap(this.resource)
    if (paint.kind === 'terrain') {
      const wanted = catalog.terrainAt(paint.terrain)
      return ({ spriteSetId, spriteId }) => catalog.terrainOfSprite(spriteSetId, spriteId) === wanted
    }
    if (paint.kind !== 'tile') return () => false
    const { sprite: wanted, isAnyOfTheName, name } = paint
    return ({ spriteSetId, spriteId }) =>
      spriteSetId === wanted.spriteSetId &&
      (spriteId === wanted.spriteId ||
        (isAnyOfTheName && this.dataOf(spriteSetId)?.sprites.find(({ id }) => id === spriteId)?.name === name))
  }

  /**
   * Where the map has it already, else where it belongs. What one sees the
   * ground through, a fern or a fence, is never laid into the cells of the
   * lowest layer: the eraser takes a cell as a whole, and the ground would go with it.
   */
  private layerFor(paint: Paint): LayerData {
    const isIt = this.isIt(paint)
    const standsOnGround = this.hasHoles(paint)
    const [lowest] = this.open('ground')
    const [most] = this.open('ground', 'hero', 'overlay')
      .filter((layer) => !standsOnGround || layer !== lowest)
      .map((layer) => ({ layer, count: this.countOn(layer, isIt) }))
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count)
    if (most) return most.layer
    const [beside = lowest] = this.open('hero')
    return standsOnGround ? beside : lowest
  }

  private hasHoles(paint: Paint): boolean {
    return paint.kind === 'tile' && this.isHoled(paint.sprite)
  }

  private isHoled({ spriteSetId, spriteId }: TileSprite): boolean {
    return this.resource.getSpriteSetResource(spriteSetId)?.hasHoles(spriteId) ?? false
  }

  /** On the ground one sees the top one, so whatever lay above it there goes. */
  private layGround(paint: Paint, layer: LayerData, tiles: readonly Tile[]): void {
    const isIt = this.isIt(paint)
    const above = this.open('ground').slice(this.open('ground').indexOf(layer) + 1)
    const seen = (tile: Tile) => {
      const over = above.flatMap((one) => this.spritesOn(one, tile)).at(-1)
      return over ?? this.spritesOn(layer, tile).at(-1)
    }
    const wanted = tiles.filter((tile) => {
      const now = seen(tile)
      return !now || !isIt(now)
    })
    for (const one of above) {
      const intents = wanted.flatMap((tile) =>
        this.spritesOn(one, tile).map(() => ({ kind: 'clear', ...tile }) as const),
      )
      this.plan(one, intents)
    }
    const clears = wanted.flatMap((tile): TerrainPaintIntent[] => {
      const there = this.spritesOn(layer, tile)
      const at = there.findLastIndex(isIt)
      // It lies there below something else, and may be another picture of the same meadow.
      return at < 0 ? [] : there.slice(at + 1).map(() => ({ kind: 'clear', ...tile }))
    })
    this.plan(layer, clears)
    const missing = wanted.filter((tile) => !this.spritesOn(layer, tile).some(isIt))
    this.plan(layer, this.brushed(paint, missing))
  }

  /** One that is brushed two by two covers the tiles beside it, so it begins only where these are meant as well. */
  private brushed(paint: Paint, tiles: readonly Tile[]): TerrainPaintIntent[] {
    if (paint.kind === 'tile') return tiles.map((tile) => ({ kind: 'tile', ...tile, sprite: paint.sprite }))
    if (paint.kind !== 'terrain') return []
    const terrain = terrainCatalogForMap(this.resource).terrainAt(paint.terrain)
    if (!terrain) return []
    const asked = new Set(tiles.map(tileName))
    const footprint = ({ x, y }: Tile) => terrainFootprintCells(terrain, x, y)
    const whole = tiles.filter((tile) => footprint(tile).every((one) => asked.has(tileName(one))))
    const covered = new Set(whole.flatMap(footprint).map(tileName))
    const alone = tiles.filter((tile) => !covered.has(tileName(tile)))
    return [...whole, ...alone].map((tile) => ({ kind: 'terrain', ...tile, terrain: paint.terrain }))
  }

  private layThing(paint: Paint, layer: LayerData, tiles: readonly Tile[]): void {
    const isIt = this.isIt(paint)
    const all = this.open('ground', 'hero', 'overlay')
    const missing = tiles.filter((tile) => !all.some((one) => this.spritesOn(one, tile).some(isIt)))
    const isWall = paint.kind === 'tile' && this.saysWall(paint.sprite)
    const own = (tile: Tile) => this.inFrontOfWalls(layer, [tile], isWall)
    for (const [onto, some] of Map.groupBy(missing, own)) {
      for (const tile of some) this.clearFor([layer, onto], tile, isWall)
      this.plan(onto, this.brushed(paint, some))
    }
  }

  /** As somebody lays it with the hand: what would stand in its walls makes room. */
  private layBuilding(stamp: BuildingStamp, origin: Tile): void {
    const at = { stamp, origin, bounds: boundsOf(this.map) }
    const room = roomForBuilding(this.resource, at)
    for (const { layerId, tileX: x, tileY: y, sprites } of room) {
      const layer = this.map.layers.find(({ id }) => id === layerId)
      const left = sprites.map(({ spriteSetId, spriteId }) => `${spriteSetId}#${spriteId}`)
      for (const one of layer ? this.spritesOn(layer, { x, y }) : []) {
        if (!left.includes(`${one.spriteSetId}#${one.spriteId}`)) this.noteDoorways({ x, y }, one)
      }
    }
    this.writeCells(room)
    if (needsRoof(this.map, at)) this.newLayer('overlay')
    this.writeCells(cellsOfPiece(this.resource, at))
  }

  /** Whether a picture of several tiles stands there with all of its tiles that are on the map. */
  stands(paint: Paint & { kind: 'piece' }, origin: Tile): boolean {
    const layers = this.open('ground', 'hero', 'overlay')
    return this.partsOf(paint, origin).every((part) => layers.some((layer) => this.holds(layer, part, part.sprite)))
  }

  private partsOf({ spriteSetId, piece }: Paint & { kind: 'piece' }, origin: Tile): PiecePart[] {
    const sheet = this.dataOf(spriteSetId)
    if (!sheet) return []
    const { columns, rows, above = 0 } = piece
    return Array.from({ length: columns * rows }, (_, i) => {
      const [x, y] = [i % columns, Math.floor(i / columns)]
      const sprite = { spriteSetId, spriteId: spriteOfPiece(sheet, piece, x, y) }
      return { x: origin.x + x, y: origin.y + y, sprite, isCrown: y < above }
    }).filter((part) => this.isOnMap(part))
  }

  private layPiece(paint: Paint & { kind: 'piece' }, origin: Tile): void {
    if (this.stands(paint, origin)) return
    const parts = this.partsOf(paint, origin)
    const [crown, trunk] = [parts.filter(({ isCrown }) => isCrown), parts.filter(({ isCrown }) => !isCrown)]
    const isWall = parts.some(({ sprite }) => this.saysWall(sprite))
    const [things = this.open('ground').at(-1)] = this.open('hero')
    const beside = things && this.inFrontOfWalls(things, trunk, isWall)
    if (things && beside) {
      for (const part of trunk) this.clearFor([things, beside], part, isWall)
      this.plan(
        beside,
        trunk.map(({ x, y, sprite }) => ({ kind: 'tile', x, y, sprite })),
      )
    }
    if (crown.length > 0) this.layCrown(crown, origin.y + paint.piece.rows, isWall)
  }

  /**
   * What is above the hero. The crowns of a forest grow into each other: the first layer that is free for it,
   * between those that are farther back and those that are nearer, and else on one layer, on top of each other.
   */
  private layCrown(crown: readonly PiecePart[], foot: number, isWall: boolean): void {
    const [first] = this.open('overlay')
    const lowest = first ? this.inFrontOfWalls(first, crown, isWall) : this.newLayer('overlay')
    const roofs = this.open('overlay')
    const isFree = (layer: LayerData) => crown.every((part) => this.spritesOn(layer, part).length === 0)
    const isBehind = (part: Tile, sprite: TileSprite) => this.footOf(part, sprite) <= foot
    const holdsOne = (layer: LayerData, isIt: typeof isBehind) =>
      crown.some((part) => this.spritesOn(layer, part).some((one) => isIt(part, one)))
    const least = Math.max(
      roofs.indexOf(lowest),
      roofs.findLastIndex((layer) => holdsOne(layer, isBehind)),
    )
    const nearer = roofs.findIndex((layer) => holdsOne(layer, (part, one) => !isBehind(part, one)))
    const roof = roofs.slice(least, nearer < 0 ? undefined : nearer).find(isFree) ?? roofs[least]
    for (const { sprite, ...tile } of crown) {
      const there = this.spritesOn(roof, tile).filter((one) => !isSamePicture(one, sprite))
      if (there.length === 0 || !this.isHoled(sprite)) this.plan(roof, [{ kind: 'tile', ...tile, sprite }])
      else {
        const at = there.findLastIndex((one) => isBehind(tile, one)) + 1
        this.write(roof, tile, there.toSpliced(at, 0, sprite))
      }
    }
  }

  /** `layer`, or where walls stand on `tiles` the next one above all of them: a shelf hangs on its wall. */
  private inFrontOfWalls(layer: LayerData, tiles: readonly Tile[], isWall: boolean): LayerData {
    const plane = planeOf(layer)
    if (isWall || plane === 'ground') return layer
    const layers = this.open(plane)
    const last = layers.findLastIndex((one) =>
      tiles.some((tile) => this.spritesOn(one, tile).some((sprite) => this.isWall(one, tile, sprite))),
    )
    return last < layers.indexOf(layer) ? layer : (layers[last + 1] ?? this.newLayer(plane))
  }

  /** Whether a tile is a part of a wall: its sheet says so, or it has no holes and goes on beside itself. */
  private isWall(layer: LayerData, { x, y }: Tile, sprite: TileSprite): boolean {
    if (this.saysWall(sprite)) return true
    const { spriteSetId, spriteId } = sprite
    const [resource, data] = [this.resource.getSpriteSetResource(spriteSetId), this.dataOf(spriteSetId)]
    const piece = pieceOfSprite(data, spriteId)?.piece
    if (!resource || !data || !piece) return false
    const goesOn = [-piece.columns, piece.columns].some((by) => this.holds(layer, { x: x + by, y }, sprite))
    return goesOn && coversAll({ data, hasHoles: (id) => resource.hasHoles(id) }, piece)
  }

  private saysWall({ spriteSetId, spriteId }: TileSprite): boolean {
    return saysWall(this.dataOf(spriteSetId), spriteId)
  }

  /** One more layer, for a map that has none for it: below the hero a roof would be a floor. */
  private newLayer(plane: keyof typeof NEW_LAYERS): LayerData {
    const known = new Set(this.map.layers.map(({ id }) => id))
    const { id: word, name } = NEW_LAYERS[plane]
    const more = Array.from({ length: known.size + 1 }, (_, i) => i + 1).find(
      (i) => !known.has(numbered(`${word}${this.mark}`, '_', i)),
    ) as number
    const id = numbered(`${word}${this.mark}`, '_', more)
    const layer: LayerData = { id, name: numbered(name, ' ', more), visible: true, plane }
    this.map.layers = [...this.map.layers, layer]
    return layer
  }

  /**
   * Whatever stands on a tile where something else comes, from the layer it would
   * lie on up to the one it gets: half a tree is worse than none. Only a wall
   * takes the place of a wall.
   */
  private clearFor([from, to]: readonly [LayerData, LayerData], tile: Tile, isWall: boolean): void {
    const plane = planeOf(to)
    if (plane === 'ground') return
    const layers = this.open(plane)
    for (const one of layers.slice(layers.indexOf(from), layers.indexOf(to) + 1)) {
      const stands = this.spritesOn(one, tile)
      // Asked before any of them goes, for a wall is known by what is beside it.
      const goes = isWall ? stands : stands.filter((sprite) => !this.isWall(one, tile, sprite))
      for (const sprite of goes) this.takePiece(one, tile, sprite)
    }
  }

  /** Finds the buildings on the map as it is now, by what one can change. */
  finder(): BuildingFinder {
    const locked = new Set(this.map.layers.flatMap((layer) => (layer.locked ? [layer.id] : [])))
    return new BuildingFinder({
      picturesAt: (x, y) => [...picturesAt(this.resource, x, y)].filter(({ layerId }) => !locked.has(layerId)),
      buildingsOf: (id) => {
        const set = this.resource.getSpriteSetResource(id)
        return set?.data ? plansOf(set) : []
      },
    })
  }

  /**
   * Any tile of a building means all of it, and with it goes what stands on the other marks. Where something
   * stands before a wall or in a room, and nothing else is marked, only that is meant.
   */
  private takeAll(tiles: readonly Tile[]): void {
    const finder = this.finder()
    // All looked up before anything goes.
    const seen = tiles.map((tile) => {
      const building = finder.at(tile.x, tile.y)
      const there = finder.cellsAt(tile.x, tile.y)
      const walls = there.filter((one) => finder.kindsOf(one).some((kind) => kind !== 'floor'))
      const isOnTop = there.length > 0 && (building?.cells ?? walls).includes(there[0])
      return { tile, building, isOnTop, there, walls }
    })
    const marked = new Set(tiles.map(tileName))
    const meant = [...new Set(seen.flatMap(({ building, isOnTop }) => (building && isOnTop ? [building] : [])))]
    // Over a house lies the ridge of the one before it, and that one is not meant.
    const standing = meant.filter(({ cells }) => onGround(cells).some((tile) => marked.has(tileName(tile))))
    const buildings = new Set(standing.length > 0 ? standing : meant)
    const own = new Set([...buildings].flatMap(({ cells }) => cells))
    for (const { tile, building, isOnTop, there, walls } of seen) {
      if (building && buildings.has(building)) {
        for (const one of there) if (one.plane !== 'ground' && !own.has(one)) this.takeThing(one, marked)
      } else if (building && isOnTop) continue
      // A wall that belongs to no whole building goes tile by tile; on one tile a window goes alone.
      else if (isOnTop) this.takeWall(tiles.length > 1 ? walls : walls.slice(0, 1), walls)
      else this.takeAway(tile)
    }
    for (const building of buildings) this.takeBuilding(building)
  }

  /** What stands on the marks goes. A fir before the house, whose top only lies over them, stays. */
  private takeThing({ layerId, ...picture }: BuildingCell, marked: ReadonlySet<string>): void {
    const layer = this.map.layers.find(({ id }) => id === layerId)
    const { x, y, columns, rows } = this.boxOf(picture, picture) ?? { ...picture, columns: 1, rows: 1 }
    const stands = Array.from({ length: columns }, (_, i) => marked.has(tileName({ x: x + i, y: y + rows - 1 })))
    // It may have gone with another tile of it.
    if (layer && stands.includes(true) && this.holds(layer, picture, picture)) this.takePiece(layer, picture, picture)
  }

  private takeBuilding({ plan, area, cells }: FoundBuilding): void {
    this.takeCells(cells)
    const { door } = drawnSize(plan, area)
    const doorway = door ? [{ x: area.x + door.x, y: area.y + door.y }] : []
    this.doorways.push(...(plan.inside ? doorway : onGround(cells)))
  }

  private takeWall(cells: readonly BuildingCell[], all: readonly BuildingCell[]): void {
    this.takeCells(cells)
    if (cells.length === all.length) this.doorways.push(...onGround(cells))
  }

  /** Takes exactly these, and nothing of what stands beside them. */
  private takeCells(cells: readonly BuildingCell[]): void {
    const layers = new Map(this.map.layers.map((layer) => [layer.id, layer]))
    for (const [layerId, some] of Map.groupBy(cells, (one) => one.layerId)) {
      const layer = layers.get(layerId)
      if (!layer) continue
      const clears: TerrainPaintIntent[] = []
      for (const own of Map.groupBy(some, tileName).values()) {
        const [{ x, y }] = own
        const there = this.spritesOn(layer, { x, y })
        const rest = own.reduce<TileSprite[]>((left, one) => {
          const at = left.findLastIndex((sprite) => isSamePicture(sprite, one))
          return at < 0 ? left : left.toSpliced(at, 1)
        }, there)
        const isTop = rest.every((one, i) => isSamePicture(one, there[i]))
        if (isTop) clears.push(...there.slice(rest.length).map(() => ({ kind: 'clear', x, y }) as const))
        else this.write(layer, { x, y }, onFloor(rest, floorOnLayer(this.resource, layer.id)))
      }
      this.plan(layer, clears)
    }
    this.groundUnder(onGround(cells))
  }

  /** A map that names no ground has a hole there now, and gets what lies most around it. */
  private groundUnder(tiles: readonly Tile[]): void {
    const grounds = this.open('ground')
    const holes = tiles.filter((tile) => grounds.every((layer) => this.spritesOn(layer, tile).length === 0))
    if (holes.length === 0) return
    const own = new Set(tiles.map(tileName))
    const around = tiles
      .flatMap(({ x, y }) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: x + dx, y: y + dy }))))
      .filter((tile) => !own.has(tileName(tile)))
    const ring = [...new Map(around.map((tile) => [tileName(tile), tile])).values()]
    const most = this.mostOn(ring) ?? this.mostOn(tilesOf(boundsOf(this.map)))
    if (most) for (const tile of holes) this.write(grounds[0], tile, [most])
  }

  /** The ground most of `tiles` have, walls aside. */
  private mostOn(tiles: readonly Tile[]): TileSprite | undefined {
    const finder = this.finder()
    const lowest = tiles.flatMap(({ x, y }) => {
      const there = finder.cellsAt(x, y).filter(({ plane }) => plane === 'ground')
      const isWall = there.some((one) => finder.kindsOf(one).some((kind) => kind !== 'floor'))
      return isWall ? [] : there.slice(-1)
    })
    const [most] = [...Map.groupBy(lowest, ({ spriteSetId, spriteId }) => `${spriteSetId}#${spriteId}`).values()]
      .toSorted((a, b) => b.length - a.length)
      .map(([{ spriteSetId, spriteId }]) => ({ spriteSetId, spriteId }))
    return most
  }

  /** What stands there, whole, and on a wall only what hangs there. Where nothing does, what lies on the ground. */
  private takeAway(tile: Tile): void {
    const standing = this.open('hero', 'overlay').flatMap((layer) =>
      this.spritesOn(layer, tile).map((sprite) => ({ layer, sprite, isWall: this.isWall(layer, tile, sprite) })),
    )
    const things = standing.filter(({ isWall }) => !isWall)
    for (const { layer, sprite } of things.length > 0 ? things : standing) this.takePiece(layer, tile, sprite)
    if (standing.length === 0) this.takeGround(tile)
  }

  /** The top one of what lies on the ground. */
  private takeGround(tile: Tile): void {
    const lying = this.open('ground').filter((layer) => this.spritesOn(layer, tile).length > 0)
    const top = lying.at(-1)
    if (!top) return
    // Without the last one there would be no ground, unless the map names what lies under everything.
    const sprites = this.spritesOn(top, tile)
    const floor = floorOnLayer(this.resource, top.id)
    // Cleared once more, the neighbours of the bare ground would get an edge towards it.
    if (isBareFloor(sprites, floor)) return
    if (floor || lying.length > 1 || sprites.length > 1) this.plan(top, [{ kind: 'clear', ...tile }])
  }

  /**
   * Takes a tile off, and with it the whole picture it belongs to, on every
   * layer that has a part of it. A map may show the foot of a lit lamp below
   * the top of another one: what fills the very same box is one picture.
   */
  private takePiece(layer: LayerData, tile: Tile, sprite: TileSprite): void {
    const box = this.boxOf(tile, sprite)
    if (!box) {
      this.takeSprite(layer, tile, sprite)
      return
    }
    this.noteDoorways(tile, sprite)
    const layers = new Set([layer, ...this.open('hero', 'overlay')])
    for (let i = 0; i < box.columns * box.rows; i++) {
      const at = { x: box.x + (i % box.columns), y: box.y + Math.floor(i / box.columns) }
      for (const one of layers) {
        for (const other of this.spritesOn(one, at)) {
          if (sameJsonValue(this.boxOf(at, other), box)) this.takeSprite(one, at, other)
        }
      }
    }
  }

  /** Before a picture goes: a door at its foot is its door. On a rug one only walks, and the door there is another one's. */
  private noteDoorways(tile: Tile, sprite: TileSprite): void {
    const box = this.boxOf(tile, sprite)
    const sheet = this.dataOf(sprite.spriteSetId)
    const piece = pieceOfSprite(sheet, sprite.spriteId)?.piece
    if (!box || !sheet || !piece) return
    const all = tilesOf({ ...box, origin: box })
    if (
      blockedTiles(
        this.resource,
        all.map(({ x, y }) => ({ tileX: x, tileY: y })),
      ).size === 0
    )
      return
    const of = namesInPiece(sheet.sprites, piece).name ?? undefined
    this.doorways.push(...all.slice(-box.columns).map((one) => ({ ...one, of })))
  }

  /** Where the picture lies that a tile is a part of, `null` for a tile by itself. */
  private boxOf({ x, y }: Tile, { spriteSetId, spriteId }: TileSprite) {
    const found = pieceOfSprite(this.dataOf(spriteSetId), spriteId)
    if (!found) return null
    const { columns, rows } = found.piece
    return { x: x - found.x, y: y - found.y, columns, rows }
  }

  /** The first row below the picture a tile is a part of. */
  private footOf(tile: Tile, sprite: TileSprite): number {
    const { y, rows } = this.boxOf(tile, sprite) ?? { y: tile.y, rows: 1 }
    return y + rows
  }

  private holds(layer: LayerData, tile: Tile, sprite: TileSprite): boolean {
    return this.spritesOn(layer, tile).some((one) => isSamePicture(one, sprite))
  }

  private takeSprite(layer: LayerData, tile: Tile, { spriteSetId, spriteId }: TileSprite): void {
    const there = this.spritesOn(layer, tile)
    const at = there.findLastIndex((one) => one.spriteSetId === spriteSetId && one.spriteId === spriteId)
    // The top one through the planner: a fence that loses a post closes there.
    if (at === there.length - 1) this.plan(layer, [{ kind: 'clear', ...tile }])
    else this.write(layer, tile, onFloor(there.toSpliced(at, 1), floorOnLayer(this.resource, layer.id)))
  }

  private write(layer: LayerData, { x, y }: Tile, sprites: readonly TileSprite[]): void {
    const editor = this.editorOf(layer)
    if (editor) setSpritesAt(editor, x, y, layer.id, sprites)
  }

  private writeCells(cells: readonly LayerCell[]): void {
    const layers = new Map(this.map.layers.map((layer) => [layer.id, layer]))
    for (const { layerId, tileX: x, tileY: y, sprites } of cells) {
      const layer = layers.get(layerId)
      if (layer) this.write(layer, { x, y }, sprites)
    }
  }

  private plan(layer: LayerData, intents: readonly TerrainPaintIntent[]): void {
    const editor = this.editorOf(layer)
    if (!editor || intents.length === 0) return
    const { cells } = planTerrainEdit({
      editor,
      layerId: layer.id,
      catalog: terrainCatalogForMap(this.resource),
      bounds: boundsOf(this.map),
      hasHoles: holesOnLayer(this.resource, layer.id),
      floor: floorOnLayer(this.resource, layer.id),
      intents,
    })
    for (const { tileX: x, tileY: y, sprites } of cells) this.write(layer, { x, y }, sprites)
  }
}
