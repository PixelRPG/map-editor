import { boundsOf, isInBounds, type MapBounds } from '../services/map-bounds.ts'
import { layerById } from '../services/map-lookup.ts'
import { DataTileMap } from './data-tile-map.ts'
import type { Loadable } from 'excalibur'
import { Logger, type Scene, type Tile, type TileMap } from 'excalibur'
import { MapEditorComponent, type TileSpriteRef } from '../components/map-editor.component.ts'
import { MapFormat } from '../format/MapFormat'
import { layerOrderIndex, sortRefsByLayerOrder } from '../services/layer-order.ts'
import { collectHiddenLayerIds } from '../services/layer-visibility.ts'
import {
  getSpritesAt,
  iterateOccupiedCoords,
  moveShadowEdges,
  parseShadowCoordKey,
  setInitialSprites,
  shadowCoordKey,
} from '../services/map-editor-shadow.service.ts'
import { fillMissingFirstGids, getSpriteGidSpan } from '../services/sprite-info.resolver.ts'
import type { LayerPlane, MapData, MapResourceOptions, SpriteSetReference } from '../types'
import type { SpriteDataSet } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE, isLayerPlane } from '../types/data/LayerData.ts'
import { loadTextFile } from '../utils'
import { extractDirectoryPath, getFilename, joinPaths } from '../utils/url'
import { readingProjectFile } from './project-file.error.ts'
import { foldShadowToLayerSprites } from './shadow-fold.ts'
import { isAboveHero } from './sheet-piece.ts'
import { SpriteSetResource } from './SpriteSetResource.ts'
import {
  type PaintedCollision,
  type TileCollisionRef,
  fromBridgeUp,
  spriteCollisionRef,
  tileCollisionOf,
} from './tile-collision.ts'
import { applyTileColliders } from './tile-collider.ts'
import { tileGraphic } from '../services/tile-graphics.manager.ts'
import { atOnce, type Bits } from '../utils/in-slices.ts'
import {
  buildPlaneTileMaps,
  collectInitialSprites,
  type InitialSprites,
  initialSpritesInBits,
  TILES_IN_A_BIT,
} from './tilemap-builder.ts'
import type { Plane } from './plane-tile-map.ts'

/**
 * Resource class for loading custom Map format into Excalibur.
 *
 * Loads the map JSON and its referenced sprite sets, builds an Excalibur
 * {@link TileMap} from the data, applies initial sprites to tiles, and hands
 * the per-tile sprite refs over to {@link MapEditorComponent} — the
 * component owns the live editor state from that point on. Editor
 * reads/writes that mutate per-tile sprites go through the component, not
 * the resource.
 */
export class MapResource implements Loadable<TileMap> {
  data!: TileMap
  private readonly headless: boolean = false
  private readonly basePath: string = ''
  private readonly filename: string = ''
  private spriteSetResources: Map<string, SpriteSetResource> = new Map()
  private readonly _preloadedSpriteSets: Map<string, SpriteSetResource>
  /** The sheets this map names and nobody could read, by id. Its cells keep naming them. */
  private readonly unreadSheets = new Map<string, SpriteSetReference>()
  private _mapData!: MapData
  private readonly _hostMapData: MapData | undefined

  /**
   * One `TileMap` per {@link LayerPlane} — built up-front in
   * {@link buildPlaneTileMaps} so callers can always grab the
   * plane-matching tilemap by component lookup, even before any
   * sprites for that plane are loaded. The `data` field (Loadable
   * contract) points at the ground-plane tilemap for backwards
   * compatibility with callers that don't know about planes.
   */
  private tileMapsByPlane: Map<LayerPlane, Plane> = new Map()
  /** How often the data was opened for a change or changed, see {@link tileMapsInBits}. */
  private tileMapsTouched = 0
  private _collisionRevision = 0

  private logger = Logger.getInstance()

  public get mapData(): MapData {
    return this._mapData
  }

  /** Absolute filesystem path to the source JSON. Useful for editors
   * that want to persist `editorData` changes back to disk. */
  public get sourcePath(): string {
    return joinPaths(this.basePath, this.filename)
  }

  constructor(path: string, options?: MapResourceOptions) {
    this.headless = options?.headless ?? this.headless
    this.basePath = extractDirectoryPath(path)
    this.filename = getFilename(path)
    this._preloadedSpriteSets = options?.preloadedSpriteSets ?? new Map()
    this._hostMapData = options?.mapData
    this.logger.debug(`MapResource created with path: ${path}`)
  }

  /** A map to be changed with {@link openForData} and not to be shown: it needs no file and no pictures. */
  static ofData(mapData: MapData): MapResource {
    const map = new MapResource('', { headless: true, mapData })
    map._mapData = mapData
    return map
  }

  private async loadSpriteSets(): Promise<void> {
    const spriteSetRefs = this._mapData.spriteSets || []

    if (spriteSetRefs.length === 0) {
      this.logger.warn('No sprite sets found in map data')
      return
    }

    for (const spriteSetRef of spriteSetRefs) {
      // Reuse pre-loaded resource if available (typically from GameProjectResource)
      const preloaded = this._preloadedSpriteSets.get(spriteSetRef.id)
      if (preloaded) {
        this.spriteSetResources.set(spriteSetRef.id, preloaded)
        this.logger.debug(`Reused pre-loaded sprite set: ${spriteSetRef.id}`)
        continue
      }

      // Otherwise load fresh (standalone MapResource usage)
      await this.loadOwnSpriteSet(spriteSetRef)
    }

    this.logger.debug(`Loaded ${this.spriteSetResources.size} sprite sets`)
  }

  /** One that cannot be read costs its own pictures only: the map opens, with empty places. */
  private async loadOwnSpriteSet(ref: SpriteSetReference): Promise<boolean> {
    const fullPath = joinPaths(this.basePath, ref.path)
    try {
      const resource = new SpriteSetResource(fullPath, { headless: this.headless })
      await resource.load()
      this.spriteSetResources.set(ref.id, resource)
      this.unreadSheets.delete(ref.id)
      this.logger.debug(`Loaded sprite set: ${ref.id} from ${fullPath}`)
      return true
    } catch (error) {
      this.logger.error(`Failed to load sprite set ${ref.id}: ${error}`)
      this.unreadSheets.set(ref.id, ref)
      return false
    }
  }

  /** The sheets this map is painted with that could not be read. */
  missingSheets(): SpriteSetReference[] {
    return [...this.unreadSheets.values()].filter(({ id }) => !this.spriteSetResources.has(id))
  }

  /** Read the missing sheets again. Answers whether one is back. */
  async retryMissingSheets(): Promise<boolean> {
    const back = await Promise.all(this.missingSheets().map((ref) => this.loadOwnSpriteSet(ref)))
    return back.includes(true)
  }

  /** Without knowing how many tiles a missing sheet has, a number given here could be one of its own. */
  private fillFirstGids(): void {
    const refs = this._mapData.spriteSets ?? []
    if (refs.some(({ id }) => !this.spriteSetResources.has(id))) return
    fillMissingFirstGids(refs, (id) => {
      const set = this.spriteSetResources.get(id)
      return set ? getSpriteGidSpan(set) : 0
    })
  }

  /** Like {@link load} with the data in hand: at once, with the sheets the project has by now. */
  useData(mapData: MapData): void {
    this.tileMapsTouched++
    this._mapData = mapData
    this.takeSpriteSets()
    this.fillFirstGids()
  }

  /**
   * Parse the map JSON + resolve its sprite sets. The Excalibur
   * `TileMap`s (one `Tile` object per cell per plane — six figures for
   * the big ported worlds) are NOT built here: projects preload every
   * map for the atlas/previews/snapshots, which only read `mapData`.
   * {@link ensureTileMaps} builds them on first scene use.
   *
   * `Loadable` consumers gate on {@link isLoaded}; the returned
   * `TileMap` is only meaningful once the tilemaps exist.
   */
  async load(): Promise<TileMap> {
    try {
      this._mapData = await readingProjectFile(this.sourcePath, async () => {
        const host = this._hostMapData
        if (!host) return MapFormat.open(await loadTextFile(this.sourcePath))
        MapFormat.validateFrame(host)
        return host
      })

      await this.loadSpriteSets()
      this.fillFirstGids()
      return this.data
    } catch (error) {
      this.logger.error(`Failed to load map: ${error}`)
      throw error
    }
  }

  /**
   * Build the per-plane `TileMap`s + the editor shadow state from the
   * loaded map data. Idempotent — the first scene to use this map
   * pays the (large) tile-allocation cost, later calls are no-ops.
   * The shadow is seeded here and not per scene: entering the map a
   * second time must keep its edits, not start from the loaded state.
   */
  ensureTileMaps(): void {
    atOnce(this.tileMapsInBits())
  }

  /**
   * {@link ensureTileMaps} bit by bit, for a map nobody sees yet. Nothing of it is there before
   * all of it is. Whoever changed the map's data or built its tiles meanwhile was right, and this begins anew.
   */
  *tileMapsInBits(): Bits<void> {
    while (this.tileMapsByPlane.size === 0) {
      if (!this._mapData) throw new Error('Map resource not loaded')
      const { tileMapsTouched } = this
      const planes = buildPlaneTileMaps(this._mapData)
      this.seedShadows(planes, yield* this.putTiles(planes, this._mapData))
      if (tileMapsTouched !== this.tileMapsTouched || this.tileMapsByPlane.size > 0) continue
      this.takeTileMaps(planes)
    }
  }

  private takeTileMaps(planes: Map<LayerPlane, Plane>): void {
    // Loadable<TileMap> contract — point `data` at the ground
    // tilemap. Callers that need a specific plane should walk the
    // scene by `TileMapPlaneComponent` instead.
    const groundTileMap = planes.get(DEFAULT_LAYER_PLANE)
    if (!groundTileMap) throw new Error('Failed to build ground tilemap')
    this.tileMapsByPlane = planes
    this.data = groundTileMap
  }

  /** Put the pictures and the walls of `data` on the tiles. Answers what lies where. */
  private *putTiles(
    planes: ReadonlyMap<LayerPlane, TileMap>,
    data: MapData,
  ): Bits<ReadonlyMap<LayerPlane, InitialSprites>> {
    const initialSprites = yield* initialSpritesInBits(data, planes, (sprite, plane) => {
      const ref = this.collisionRef(sprite.spriteSetId, sprite.spriteId, sprite.solid)
      return plane === 'overlay' ? this.refAboveHero(sprite, ref) : ref
    })
    yield* this.applyInitialGraphics(planes, initialSprites)
    return initialSprites
  }

  /**
   * Like {@link ensureTileMaps}, but only to edit the map's data: no pictures,
   * no walls and hardly any tiles. {@link releaseTileMaps} ends it.
   */
  openForData(): void {
    if (this.tileMapsByPlane.size > 0) return
    if (!this._mapData) throw new Error('Map resource not loaded')
    this.tileMapsTouched++
    const planes = buildPlaneTileMaps(this._mapData, DataTileMap)
    this.tileMapsByPlane = planes
    this.seedShadows(planes, spritesOnly(this._mapData, planes))
  }

  private seedShadows(
    planes: ReadonlyMap<LayerPlane, TileMap>,
    initialSprites: ReadonlyMap<LayerPlane, InitialSprites>,
  ): void {
    for (const [plane, tileMap] of planes) {
      const editorComponent = new MapEditorComponent()
      setInitialSprites(editorComponent, initialSprites.get(plane) ?? new Map())
      tileMap.addComponent(editorComponent)
    }
  }

  /**
   * Bring what was painted into the map's data and let the tilemaps go, for a
   * map no scene shows. The next one to show it builds them from the data, so
   * an edit made to the data in between is not undone by an older shadow.
   */
  releaseTileMaps(): void {
    this.tileMapsTouched++
    this.syncShadowToMapData()
    this.tileMapsByPlane = new Map()
  }

  /**
   * Change the data and build the tilemaps anew from it, of the kind they were.
   * `change` sees all that was painted. Take the old ones out of the scene first.
   */
  rebuildTileMaps(change: (map: MapData) => void): void {
    const { isForData } = this
    this.releaseTileMaps()
    change(this._mapData)
    this._collisionRevision++
    if (isForData) this.openForData()
    else this.ensureTileMaps()
    if (this.swimming) this.refreshWater()
  }

  /**
   * Change the data so that the map ends elsewhere, and move the edges of the tilemaps along. What stays on
   * the map has to stay as it was: only the cells that are new are filled, or a big map stood still for it.
   */
  moveEdges(change: (map: MapData) => void): void {
    const before = boundsOf(this._mapData)
    this.tileMapsTouched++
    this.syncShadowToMapData()
    change(this._mapData)
    this._collisionRevision++
    for (const tileMap of this.tileMapsByPlane.values()) tileMap.moveEdges(this._mapData)
    const added = onlyOutside(this._mapData, before)
    const planes = this.tileMapsByPlane
    const sprites = this.isForData ? spritesOnly(added, planes) : atOnce(this.putTiles(planes, added))
    for (const [plane, tileMap] of planes) {
      const editor = tileMap.get(MapEditorComponent)
      if (editor) moveShadowEdges(editor, this._mapData, sprites.get(plane) ?? new Map())
    }
    // Only what is new: a thing may hold a tile of the others solid, like a rock in the water.
    if (this.swimming) this.refreshWater((x, y) => !isInBounds(before, x, y))
  }

  /** Whether only the data is open, see {@link openForData}. */
  private get isForData(): boolean {
    return this.tileMapsByPlane.get(DEFAULT_LAYER_PLANE) instanceof DataTileMap
  }

  addToScene(scene: Scene): void {
    this.ensureTileMaps()
    for (const tileMap of this.tileMapsByPlane.values()) scene.add(tileMap)
  }

  private *applyInitialGraphics(
    planes: ReadonlyMap<LayerPlane, TileMap>,
    initialSprites: ReadonlyMap<LayerPlane, InitialSprites>,
  ): Bits<void> {
    // Hot loop on first render — collect once, branch in the inner
    // loop. Shared with `rebuildAllTileGraphics` so the two paths
    // can't disagree on what "hidden" means.
    const hiddenLayerIds = collectHiddenLayerIds(this)
    // The same draw-order rule `rebuildAllTileGraphics` applies on every
    // later paint, so the first frame and the thousandth agree.
    const layerOrder = layerOrderIndex(this._mapData.layers)

    for (const [plane, initial] of initialSprites) {
      const tileMap = planes.get(plane)
      if (!tileMap) continue
      let count = 0
      for (const [key, refs] of initial) {
        if (count++ % TILES_IN_A_BIT === 0) yield
        const sortedRefs = sortRefsByLayerOrder(refs, layerOrder)
        const { tileX, tileY } = parseShadowCoordKey(key)
        const tile = tileMap.getTile(tileX, tileY)
        if (!tile) continue

        for (const ref of sortedRefs) {
          if (hiddenLayerIds.has(ref.layerId)) continue
          const spriteSet = this.spriteSetResources.get(ref.spriteSetId)
          const graphic = spriteSet && tileGraphic(spriteSet, ref)
          if (graphic) tile.addGraphic(graphic)
        }
      }
    }
  }

  /**
   * Get the `TileMap` entity for a specific plane. Returns
   * `undefined` only when the map hasn't been loaded yet — every
   * loaded map has all three planes built up-front.
   *
   * Use this when you have a layer (or a `LayerPlane`) in hand and
   * need to read / write its tilemap directly. For lookup from
   * within a `Scene` without the `MapResource` in scope, look up
   * by `TileMapPlaneComponent` instead.
   */
  getTileMapForPlane(plane: LayerPlane): TileMap | undefined {
    return this.tileMapsByPlane.get(plane)
  }

  /**
   * Resolve the tilemap that owns a given layer id by routing
   * through the layer's `plane`. Returns `undefined` if the layer
   * id is unknown.
   */
  getTileMapForLayer(layerId: string): TileMap | undefined {
    const layer = layerById(this._mapData, layerId)
    if (!layer) return undefined
    return this.getTileMapForPlane(layer.plane ?? DEFAULT_LAYER_PLANE)
  }

  /** Iterate every tilemap built for this map (one per plane). */
  *tileMaps(): IterableIterator<TileMap> {
    for (const t of this.tileMapsByPlane.values()) yield t
  }

  /** Take over the project's sets this map names and did not have yet. Answers whether there was one. */
  takeSpriteSets(): boolean {
    let taken = false
    for (const { id } of this._mapData?.spriteSets ?? []) {
      const set = this._preloadedSpriteSets.get(id)
      if (!set || this.spriteSetResources.has(id)) continue
      this.spriteSetResources.set(id, set)
      taken = true
    }
    return taken
  }

  /** The list of sheets the map names is another one. */
  followSheets(): void {
    const named = new Set(this._mapData?.spriteSets?.map(({ id }) => id))
    for (const id of [...this.spriteSetResources.keys()]) if (!named.has(id)) this.dropSpriteSet(id)
    this.takeSpriteSets()
  }

  /** The tiles of the sheet that lie on the map right now, unsaved strokes included. */
  tilesOf(spriteSetId: string): { layerId: string; tileX: number; tileY: number }[] {
    const isOf = (ref: { spriteSetId?: string }) => ref.spriteSetId === spriteSetId
    if (this.tileMapsByPlane.size === 0)
      return (this._mapData?.layers ?? []).flatMap((layer) =>
        (layer.sprites ?? []).filter(isOf).map(({ x, y }) => ({ layerId: layer.id, tileX: x, tileY: y })),
      )
    return [...this.tileMapsByPlane.values()].flatMap((tileMap) =>
      Object.entries(tileMap.get(MapEditorComponent)?.sprites ?? {}).flatMap(([cell, refs]) => {
        const [tileX, tileY] = cell.split(',').map(Number)
        return refs.filter(isOf).map(({ layerId }) => ({ layerId, tileX, tileY }))
      }),
    )
  }

  /** The map no longer names this sheet. */
  dropSpriteSet(spriteSetId: string): void {
    this.spriteSetResources.delete(spriteSetId)
  }

  /**
   * Look up a sprite-set resource by id: the map's own referenced sets
   * first, then the pre-loaded project-level sets. The fallback makes
   * project-only sets resolvable through the map — character appearance
   * sheets (e.g. the hero's) live on the project but are not
   * referenced by any map JSON, yet placed Cast NPCs must render their
   * sprite on this map (`entity/visual-graphic.ts`).
   */
  getSpriteSetResource(spriteSetId: string): SpriteSetResource | undefined {
    return this.spriteSetResources.get(spriteSetId) ?? this._preloadedSpriteSets.get(spriteSetId)
  }

  /**
   * Fold the live editor shadow (`MapEditorComponent.sprites`) on
   * every plane's tilemap back into `mapData.layers[].sprites[]`.
   *
   * Paints mutate the shadow only — `mapData.layers` stays at the
   * load-time snapshot until something explicitly syncs it. Callers
   * that need a current view of the map (disk persist, project
   * snapshot for a late-joining peer) MUST call this first.
   *
   * Per-layer sprite arrays are rebuilt deterministically from the
   * shadow (sorted by `(y, x)`) so wire bytes are stable
   * across runs of the host and friendly to diff tools when the
   * file lands on disk.
   *
   * Returns true when at least one layer was updated, false when
   * `mapData` is unloaded (no-op safe to call mid-load).
   */
  syncShadowToMapData(): boolean {
    if (!this._mapData) return false
    // No plane tilemaps = this map was loaded (e.g. for a snapshot) but
    // never opened in a scene, so there's no editor shadow to fold in.
    // Bail out — otherwise the write-back loop below would overwrite the
    // loaded on-disk sprites with an empty shadow (data loss).
    if (this.tileMapsByPlane.size === 0) return false

    const shadows = [...this.tileMapsByPlane.values()]
      .map((tileMap) => tileMap.get(MapEditorComponent)?.sprites)
      .filter((sprites) => sprites !== undefined)
    const spritesPerLayer = foldShadowToLayerSprites(shadows)
    for (const layer of this._mapData.layers) {
      // A layer that never had tiles keeps having no `sprites` key, so
      // saving does not touch layers nobody painted on. A friend's newer app
      // can add a layer on a plane that has no tilemap here: its tiles stay too.
      if (!isLayerPlane(layer.plane ?? DEFAULT_LAYER_PLANE)) continue
      const sprites = spritesPerLayer.get(layer.id) ?? []
      if (sprites.length > 0 || layer.sprites) layer.sprites = sprites
    }
    return true
  }

  /**
   * Re-apply `tile.solid` for every tile currently displaying a
   * sprite with id `(spriteSetId, spriteId)`. Called when the user
   * toggles `solid` on a sprite definition from the Tiles view so
   * every placement of that sprite flips collision immediately.
   *
   * Walks the live editor shadow (`MapEditorComponent`) on every
   * tilemap rather than `mapData.layers[].sprites[]` — paint/erase
   * during playtest only mutates the shadow; mapData stays stale
   * until save. Anchoring on the shadow keeps Brush-page toggles and
   * runtime paints consistent.
   */
  refreshTileSolidsForSprite(spriteSetId: string, spriteId: number): void {
    this.refreshTileSolidsWhere((r) => r.spriteSetId === spriteSetId && r.spriteId === spriteId)
  }

  /**
   * Re-apply `tile.solid` for every placement of ANY sprite of the
   * given set. Used when a peer's sprite-set descriptor update arrives
   * over collab — the wire payload carries the whole descriptor, not
   * which sprite's flags changed, so the whole set's placements are
   * recomputed (same single pass over occupied coords as the
   * per-sprite variant).
   */
  refreshTileSolidsForSpriteSet(spriteSetId: string): void {
    this.refreshTileSolidsWhere((r) => r.spriteSetId === spriteSetId)
  }

  /** Re-apply what blocks on every tile, after a sheet came or went. */
  refreshAllTileSolids(): void {
    this.refreshTileSolidsWhere(() => true)
  }

  private swimming = false
  /** Tiles that are open for this run's swimmer only. */
  private readonly swimOnly = new WeakSet<Tile>()

  /** Whether a run whose hero can swim is on. */
  get isSwimming(): boolean {
    return this.swimming
  }

  /** Whether `tile` is a wall for everybody but the swimmer. */
  needsSwimming(tile: Tile): boolean {
    return this.swimOnly.has(tile)
  }

  /** Open the `swimmable` walls of this map for a run whose hero can swim, or close them again. */
  setSwimming(swimming: boolean): void {
    if (this.swimming === swimming) return
    this.swimming = swimming
    this.refreshWater()
  }

  private refreshWater(isMeant?: (x: number, y: number) => boolean): void {
    this.refreshTileSolidsWhere(
      (r) => this.definitionOf(r.spriteSetId, r.spriteId)?.tileProperties?.swimmable === true,
      isMeant,
    )
  }

  /** The cells where a gate stands during a run, and whether it is open. */
  private readonly gates = new Map<string, boolean>()

  /**
   * Say that a gate stands at a cell for this run: shut, open, or `null` for
   * none any more. Nothing painted on the cell of an open gate is in the way.
   * Answers whether anything changed; the caller asks for the tiles anew.
   */
  setGate(tileX: number, tileY: number, isOpen: boolean | null): boolean {
    const key = shadowCoordKey(tileX, tileY)
    if ((this.gates.get(key) ?? null) === isOpen) return false
    if (isOpen === null) this.gates.delete(key)
    else this.gates.set(key, isOpen)
    return true
  }

  /** Whether a gate stands at a cell during this run, open or shut. */
  hasGate(tileX: number, tileY: number): boolean {
    return this.gates.has(shadowCoordKey(tileX, tileY))
  }

  /** Whether any gate stands on this map during this run. */
  get hasGates(): boolean {
    return this.gates.size > 0
  }

  /**
   * Bumped whenever a sprite-set definition change has been folded back
   * into the live tiles — the stamp a derived view of this map's
   * collision validates its cache against.
   *
   * The shadow's own `revision` counts tile *writes* and so misses this
   * entirely: marking a tile "Wall" in the tileset changes what every
   * placement of it blocks without touching a single cell.
   */
  get collisionRevision(): number {
    return this._collisionRevision
  }

  /** Recompute `tile.solid` for every tile holding a sprite ref matching `matches`. */
  private refreshTileSolidsWhere(
    matches: (ref: TileSpriteRef) => boolean,
    isMeant: (x: number, y: number) => boolean = () => true,
  ): void {
    this._collisionRevision++
    for (const tilemap of this.tileMapsByPlane.values()) {
      const editor = tilemap.get(MapEditorComponent)
      if (!editor) continue
      for (const { tileX, tileY } of iterateOccupiedCoords(editor)) {
        if (!isMeant(tileX, tileY)) continue
        const refs = getSpritesAt(editor, tileX, tileY)
        if (refs.some(matches)) {
          const tile = tilemap.getTile(tileX, tileY)
          if (tile) this.refreshTileSolidFromEditor(tilemap, tile)
        }
      }
    }
  }

  /** Re-apply what blocks wherever a bridge is painted, after the layers changed their order. */
  refreshBridges(): void {
    const bridges = new Set<string>()
    for (const [setId, { data }] of this.spriteSetResources) {
      for (const { id, tileProperties } of data?.sprites ?? [])
        if (tileProperties?.carries) bridges.add(`${setId}:${id}`)
    }
    if (bridges.size > 0) this.refreshTileSolidsWhere((r) => bridges.has(`${r.spriteSetId}:${r.spriteId}`))
  }

  /**
   * Recompute `tile.solid` and the tile's collision shapes on
   * `tilemap`'s tile from the live editor shadow state. Called by
   * `layer.manager.ts` after every paint / erase so collision tracks
   * edits in real time. The fold over the stacked sprites is the pure
   * {@link tileCollisionOf}: solidity unions, and a full-tile wall
   * beats the partial shapes stacked with it. A tile of the hero's plane
   * takes the ground below it along: it may have got or lost a bridge.
   */
  refreshTileSolidFromEditor(tilemap: TileMap, tile: Tile): void {
    const editor = tilemap.get(MapEditorComponent)
    if (!editor) return
    const collision = this.collisionAt(editor, tile.x, tile.y)
    tile.isSolid = collision.solid
    if (!collision.solid && this.isSwimmableWall(editor, tile.x, tile.y)) this.swimOnly.add(tile)
    else this.swimOnly.delete(tile)
    applyTileColliders(tile, collision.colliders ?? [])
    const ground = tilemap === this.tileMapsByPlane.get('hero') ? this.tileMapsByPlane.get('ground') : undefined
    const below = ground?.get(MapEditorComponent)
    if (!ground || !below || getSpritesAt(below, tile.x, tile.y).length === 0) return
    const groundTile = ground.getTile(tile.x, tile.y)
    if (groundTile) this.refreshTileSolidFromEditor(ground, groundTile)
  }

  /** What one can touch at a cell of a plane, the lowest first: nothing that lies under a bridge or in an open gate. */
  private refsToTouch<T extends Pick<TileCollisionRef, 'carries'>>(
    editor: MapEditorComponent,
    tileX: number,
    tileY: number,
    toRef: (ref: TileSpriteRef) => T,
  ): readonly T[] {
    if (this.hasGates && this.gates.get(shadowCoordKey(tileX, tileY))) return []
    const refs = getSpritesAt(editor, tileX, tileY)
    const hero = this.tileMapsByPlane.get('hero')?.get(MapEditorComponent)
    if (hero && editor === this.tileMapsByPlane.get('ground')?.get(MapEditorComponent)) {
      const above = getSpritesAt(hero, tileX, tileY)
      if (above.some((r) => toRef(r).carries)) return []
    }
    const found = refs.map(toRef)
    if (editor === this.tileMapsByPlane.get('overlay')?.get(MapEditorComponent)) {
      return found.map((ref, i) => this.refAboveHero(refs[i], ref))
    }
    if (!found.some(({ carries }) => carries)) return found
    return fromBridgeUp(sortRefsByLayerOrder(refs, layerOrderIndex(this._mapData.layers)).map(toRef))
  }

  /** `ref` of a sprite above the hero: behind the crown of a tree one can walk, whatever its tile is anywhere else. */
  private refAboveHero<T extends Pick<TileCollisionRef, 'carries'>>(
    sprite: Pick<TileSpriteRef, 'spriteSetId' | 'spriteId' | 'solid'>,
    ref: T,
  ): T {
    const isCrown =
      sprite.solid === undefined && isAboveHero(this.getSpriteSetResource(sprite.spriteSetId)?.data, sprite.spriteId)
    return { ...ref, carries: false, ...(isCrown && { solid: false }) }
  }

  /**
   * What blocks at one cell of one plane, folded from that plane's live
   * shadow — the rule {@link refreshTileSolidFromEditor} applies to the
   * tile, available to read without a `Tile` in hand.
   *
   * Exported so overlays that *draw* collision (the "Show walls"
   * hatching) ask the same question the collider build asks, instead of
   * re-deriving solidity from sprite definitions and drifting from it.
   *
   * `memo` is an optional per-pass cache for what a definition means,
   * for a full-map pass over a few sprites. It is deliberately
   * caller-owned and short-lived — a cache kept across passes would
   * have to be invalidated on every descriptor edit.
   */
  collisionAt(
    editor: MapEditorComponent,
    tileX: number,
    tileY: number,
    memo?: Map<string, TileCollisionRef>,
  ): PaintedCollision {
    return tileCollisionOf(
      this.refsToTouch(editor, tileX, tileY, (r) => {
        if (!memo) return this.collisionRef(r.spriteSetId, r.spriteId, r.solid)
        const key = `${r.spriteSetId}:${r.spriteId}:${r.solid}`
        let ref = memo.get(key)
        if (!ref) {
          ref = this.collisionRef(r.spriteSetId, r.spriteId, r.solid)
          memo.set(key, ref)
        }
        return ref
      }),
    )
  }

  /**
   * What a sprite reference contributes to its tile's collision,
   * resolved against this map's loaded sprite-set definitions. The
   * rules live in the pure {@link spriteCollisionRef}; this only owns
   * the lookup.
   */
  private collisionRef(spriteSetId: string, spriteId: number, placementSolid?: boolean): TileCollisionRef {
    const definition = this.definitionOf(spriteSetId, spriteId)
    const ref = spriteCollisionRef(definition, placementSolid)
    return this.opensForSwimmer(definition, placementSolid) ? { ...ref, solid: false } : ref
  }

  /** Whether a sprite is in the way where it is painted, all of it or a part, whoever swims and whatever is open. */
  blocksAsPainted(spriteSetId: string, spriteId: number, placementSolid?: boolean): boolean {
    return spriteCollisionRef(this.definitionOf(spriteSetId, spriteId), placementSolid).solid === true
  }

  private opensForSwimmer(definition: SpriteDataSet | undefined, placementSolid?: boolean): boolean {
    return this.swimming && definition?.tileProperties?.swimmable === true && placementSolid === undefined
  }

  private isSwimmableWall(editor: MapEditorComponent, tileX: number, tileY: number): boolean {
    if (!this.swimming) return false
    return this.refsToTouch(editor, tileX, tileY, (r) => {
      const definition = this.definitionOf(r.spriteSetId, r.spriteId)
      const { solid, carries } = spriteCollisionRef(definition)
      return { carries, opens: this.opensForSwimmer(definition, r.solid) && solid }
    }).some(({ opens }) => opens)
  }

  private definitionOf(spriteSetId: string, spriteId: number) {
    const sprites = this.spriteSetResources.get(spriteSetId)?.data?.sprites
    // Asked for every tile of a map, and a sheet of a thousand almost always lists them in order.
    const there = sprites?.[spriteId]
    return there?.id === spriteId ? there : sprites?.find((s) => s.id === spriteId)
  }

  getAllSpriteSetResources(): Map<string, SpriteSetResource> {
    return this.spriteSetResources
  }

  /**
   * The first layer that can accept paint — the editor's fallback target
   * when no active layer is set (pencil/object preview, TileEditorSystem).
   *
   * Deliberately NOT filtered by visibility: a hidden first layer must
   * still be the fallback target (matching its on-disk order). Filtering
   * by `visible` here meant hiding the first layer silently redirected
   * paint to a different visible layer — or, with every layer hidden,
   * returned null so paint landed nowhere.
   */
  getFirstLayerId(): string | null {
    const first = this._mapData.layers[0]
    return first ? first.id : null
  }

  get isLoaded(): boolean {
    // Loaded = map data parsed. The TileMaps build lazily on first
    // scene use (`ensureTileMaps`) — `data` stays unset until then.
    return !!this._mapData
  }
}

/** What lies where, for a map whose data is open and nothing else. */
function spritesOnly(data: MapData, planes: ReadonlyMap<LayerPlane, TileMap>): Map<LayerPlane, InitialSprites> {
  return collectInitialSprites(data, planes, () => ({ solid: false }))
}

/** `map` with the tiles that are not on the cells of `bounds`. */
function onlyOutside(map: MapData, bounds: MapBounds): MapData {
  const layers = map.layers.map((layer) => ({
    ...layer,
    sprites: layer.sprites?.filter(({ x, y }) => !isInBounds(bounds, x, y)),
  }))
  return { ...map, layers }
}
