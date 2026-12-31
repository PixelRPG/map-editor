import {
  boundsOf,
  copyTileSprite,
  DEFAULT_LAYER_PLANE,
  floorOnLayer,
  getSpritesAt,
  holesOnLayer,
  isInBounds,
  isLayerDataVisible,
  type LayerData,
  type LayerPlane,
  type MapData,
  MapEditorComponent,
  MapResource,
  onFloor,
  pieceOfSprite,
  planTerrainEdit,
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

import { coversAll, saysWall } from './walls.ts'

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
  /** Takes away what stands there. */
  | { readonly kind: 'nothing'; readonly name: string }

export const isOnMap = (map: MapData, { x, y }: Tile): boolean => isInBounds(boundsOf(map), x, y)
export const tileName = ({ x, y }: Tile): string => `${x},${y}`
const NEW_LAYERS = {
  hero: { id: 'layer_on_wall', name: 'On the wall' },
  overlay: { id: 'layer_above', name: 'Above' },
} as const
const numbered = (word: string, between: string, i: number) => (i > 1 ? `${word}${between}${i}` : word)
const planeOf = ({ plane }: LayerData): LayerPlane => plane ?? DEFAULT_LAYER_PLANE

/** `map` with its sheets, to be asked for its walls and changed on its data. Nobody sees it. */
export function mapOnData(map: MapData, sheets: Sheets): MapResource {
  const resource = new MapResource('', { headless: true, mapData: map, preloadedSpriteSets: new Map(sheets) })
  resource.useData(map)
  return resource
}

/**
 * A map one paints on by what a thing is, not by layers: which one gets it
 * follows from the map and from the picture, as somebody would choose it in the
 * maker. Edges and floors are up to the planner of the engine. {@link done} writes it into the data.
 */
export class MapCanvas {
  readonly resource: MapResource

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

  /** Paints all of `tiles`; of a picture of several tiles each of them is its top left one. */
  paint(paint: Paint, tiles: readonly Tile[]): void {
    if (paint.kind === 'piece') for (const tile of tiles) this.layPiece(paint, tile)
    else if (paint.kind === 'nothing') for (const tile of tiles) this.takeAway(tile)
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
    if (paint.kind !== 'tile') return false
    const { spriteSetId, spriteId } = paint.sprite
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

  private layPiece({ spriteSetId, piece }: Paint & { kind: 'piece' }, origin: Tile): void {
    const sheet = this.dataOf(spriteSetId)
    if (!sheet) return
    const { columns, rows, above = 0 } = piece
    const parts = Array.from({ length: columns * rows }, (_, i) => {
      const [x, y] = [i % columns, Math.floor(i / columns)]
      const sprite = { spriteSetId, spriteId: spriteOfPiece(sheet, piece, x, y) }
      return { x: origin.x + x, y: origin.y + y, sprite, isCrown: y < above }
    }).filter((part) => this.isOnMap(part))
    const isThere = ({ sprite, ...tile }: (typeof parts)[number]) =>
      this.open('ground', 'hero', 'overlay').some((layer) => this.holds(layer, tile, sprite))
    if (parts.every(isThere)) return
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
    if (crown.length === 0) return
    const [first] = this.open('overlay')
    const lowest = first ? this.inFrontOfWalls(first, crown, isWall) : this.newLayer('overlay')
    const roofs = this.open('overlay')
    const isFree = (layer: LayerData) => crown.every((part) => this.spritesOn(layer, part).length === 0)
    // The crowns of a forest grow into each other, and a map may have two layers for it.
    const roof = roofs.slice(roofs.indexOf(lowest)).find(isFree) ?? lowest
    this.plan(
      roof,
      crown.map(({ x, y, sprite }) => ({ kind: 'tile', x, y, sprite })),
    )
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

  /** What stands there, whole, and on a wall only what hangs there. Where nothing does, what lies on the ground. */
  private takeAway(tile: Tile): void {
    const standing = this.open('hero', 'overlay').flatMap((layer) =>
      this.spritesOn(layer, tile).map((sprite) => ({ layer, sprite, isWall: this.isWall(layer, tile, sprite) })),
    )
    const things = standing.filter(({ isWall }) => !isWall)
    for (const { layer, sprite } of things.length > 0 ? things : standing) this.takePiece(layer, tile, sprite)
    if (standing.length > 0) return
    const lying = this.open('ground').filter((layer) => this.spritesOn(layer, tile).length > 0)
    const top = lying.at(-1)
    // Without the last one there would be no ground.
    if (top && (lying.length > 1 || this.spritesOn(top, tile).length > 1)) this.plan(top, [{ kind: 'clear', ...tile }])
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

  /** Where the picture lies that a tile is a part of, `null` for a tile by itself. */
  private boxOf({ x, y }: Tile, { spriteSetId, spriteId }: TileSprite) {
    const found = pieceOfSprite(this.dataOf(spriteSetId), spriteId)
    if (!found) return null
    const { columns, rows } = found.piece
    return { x: x - found.x, y: y - found.y, columns, rows }
  }

  private holds(layer: LayerData, tile: Tile, { spriteSetId, spriteId }: TileSprite): boolean {
    return this.spritesOn(layer, tile).some((one) => one.spriteSetId === spriteSetId && one.spriteId === spriteId)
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
