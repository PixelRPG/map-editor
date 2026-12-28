import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { GameProjectResource, type MapData, type MoodColour, mapPixelRect } from '@pixelrpg/engine'
import { BakeCache, buildCacheKey } from './bake-cache.ts'
import { collectSheets, renderInPieces, wholeMap } from './map-preview.bake.ts'
import { keepPicture, keptPicture } from './map-preview.disk.ts'
import { areUnchanged, type FileStates, statesOf } from './map-preview.files.ts'
import { pictureMap } from './map-preview.picture.ts'
import { buildDrawOps, type SheetRange } from './map-preview.ops.ts'
import { fingerprintMapData, destRect, fitBakeScale } from './map-preview.geometry.ts'
import { titlePicturePath, titleTexture } from './map-preview.title.ts'

/** A finished bake, kept so widget rebuilds don't re-render the map. */
interface BakedPreview {
  texture: Gdk.Texture
  mapWidth: number
  mapHeight: number
  /** The title picture of the game: no tiles, so it is made smaller smoothly. */
  isTitle?: boolean
  /** Of a whole project read from disk: it need not be read again while these stay as they are. */
  files: FileStates | null
}

/**
 * Cap a bake's longest edge — previews are thumbnails, and an atlas card
 * that outgrows this upscales the bake rather than holding a texture
 * proportional to the world.
 */
const BAKE_MAX_EDGE = 512
/** A title picture fills its card, and the widest one is 720. */
const TITLE_MAX_EDGE = 768

/** Begins the key of a whole game read from disk. */
const PROJECT_KEY = 'path:'

/** How much of the text's colour is in the room around a map. */
const PALE_ALPHA = 0.06

/** Baked textures kept across widget rebuilds (≤512px ≈ ≤1 MB each). */
const BAKE_CACHE_MAX = 48

/**
 * Renders a static thumbnail of a project map by compositing each
 * tile sprite onto a `Gtk.Snapshot`. Used by the welcome view's
 * template cards, the recent-projects list and the atlas scene cards.
 *
 * Why a custom widget instead of an `Engine`: each `Engine` would spin
 * up its own Excalibur runtime + GL context, which is wasteful for
 * tiny static previews. This widget loads the project, decodes the
 * sprite-sheets via the existing `GdkSpriteSetResource` pipeline and
 * rasterises the tiles ONCE into a small texture (the "bake",
 * assembled by `map-preview.bake.ts`).
 *
 * One content mode: the whole map scaled into the widget, longest
 * texture edge capped at {@link BAKE_MAX_EDGE}. Welcome/template cards,
 * the recent-projects list and the atlas's zoomable scene cards all
 * want the same thing — the map, whole, at whatever size the host
 * allocates.
 *
 * Rendering strategy (the ported worlds have 100k+ tiles, so the
 * naive paint-every-tile path is too hot for the main loop):
 *
 * - The widget itself never paints individual tiles. Until its bake
 *   is ready it is pale, or has the colour its host chose, with the map's
 *   own `backgroundColor`; then it paints the baked texture (O(1)).
 * - Bakes run through a module-wide queue, one after the other, at idle
 *   priority and in pieces of a few hundredths of a second: the window
 *   answers and draws between two pieces of a large map.
 * - Draw ops are built per bake from the retained map data and dropped
 *   right after — no six-figure op arrays held per card.
 * - Finished bakes land in a small LRU cache keyed by a content
 *   fingerprint of the map, so re-entering the atlas reuses the
 *   textures instead of re-rendering. The picture of a whole game is also
 *   kept on disk for the next start (`map-preview.disk.ts`).
 */
export class MapPreview extends Gtk.Widget {
  // ── module-wide bake machinery ────────────────────────────────────
  // LRU (least-recently-STORED) bake cache — the bounded-cache + cache-key
  // logic lives in the GTK-free `bake-cache.ts` so it is unit-tested.
  private static _cache = new BakeCache<BakedPreview>(BAKE_CACHE_MAX)
  private static _queue: MapPreview[] = []
  /** The bake that is under way: one more `next()` is its next piece. */
  private static _atWork: Generator<void, void> | null = null
  private static _pumpScheduled = false

  private _mapWidth = 0
  private _mapHeight = 0
  private _accentColor: Gdk.RGBA
  /** The host chose the colour, for the room beside the map too. */
  private _hasAccent = false
  /** Map-declared fill behind the tiles (`MapData.backgroundColor`). */
  private _mapBackground: Gdk.RGBA | null = null
  private _tint: MoodColour | null = null
  private _loaded = false
  private _isTitle = false
  /**
   * Texture matching the CURRENT content, or `null` while a (re-)bake
   * is queued.
   */
  private _baked: Gdk.Texture | null = null
  /** Retained source for (re-)bakes; ops are derived per bake. */
  private _source: { mapData: MapData; ranges: SheetRange[]; files: FileStates | null } | null = null
  /**
   * Cache key for this widget's map (`path:<project>` or
   * `map:<project>:<id>:<fingerprint>`). Null = nothing to cache.
   */
  private _cacheKeyBase: string | null = null

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgMapPreview',
        Properties: {
          'accent-color': GObject.ParamSpec.string(
            'accent-color',
            'Accent color',
            'Fallback background colour used when the project has no tile data',
            GObject.ParamFlags.READWRITE,
            '#3a3a40',
          ),
        },
      },
      MapPreview,
    )
  }

  constructor() {
    super()
    this._accentColor = new Gdk.RGBA()
    this._accentColor.parse('#3a3a40')
    this.can_target = false
  }

  private static _enqueue(preview: MapPreview): void {
    if (!MapPreview._queue.includes(preview)) MapPreview._queue.push(preview)
    MapPreview._pump()
  }

  /** One piece per idle tick so the frame clock breathes between them. */
  private static _pump(): void {
    if (MapPreview._pumpScheduled || (!MapPreview._atWork && !MapPreview._queue.length)) return
    MapPreview._pumpScheduled = true
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      MapPreview._pumpScheduled = false
      MapPreview._atWork ??= MapPreview._queue.shift()?._runBake() ?? null
      if (MapPreview._atWork?.next().done) MapPreview._atWork = null
      MapPreview._pump()
      return GLib.SOURCE_REMOVE
    })
  }

  get accentColor(): string {
    return this._accentColor.to_string()
  }

  set accentColor(value: string) {
    if (!this._accentColor.parse(value)) return
    this._hasAccent = true
    this.queue_draw()
  }

  /**
   * A see-through colour over the map, as a mood lays it there in a run. Not
   * part of the bake, so previews of one map in several moods share one.
   */
  set tint(colour: MoodColour | null) {
    this._tint = colour
    this.queue_draw()
  }

  /**
   * Load a project from disk and show its title picture, or the map that stands for it
   * ({@link pictureMap}). Resolves once the
   * preview is ready to paint, even if loading failed (in which case
   * the widget renders the accent placeholder).
   *
   * Used by the welcome view, where each template card owns its own
   * fetch. A previously baked texture for the same project paints
   * immediately, and that is all while its files are as they were; else
   * the load continues in the background and swaps in a fresh bake (so an
   * edited project heals its thumbnail).
   * Atlas/inspector previews reuse the already-loaded resource via
   * {@link setFromResource}.
   */
  async loadProject(projectPath: string): Promise<void> {
    this._cacheKeyBase = PROJECT_KEY + projectPath
    const cached = MapPreview._cache.get(this._cacheKeyBase) ?? keptPicture(projectPath)
    if (cached) {
      MapPreview._cache.set(this._cacheKeyBase, cached)
      this._showBaked(cached)
    }
    if (cached?.files && areUnchanged(cached.files)) return
    const began = Date.now()
    try {
      const resource = new GameProjectResource(projectPath, {
        preloadAllMaps: true,
        preloadAllSpriteSets: true,
      })
      await resource.load()
      const title = titleTexture(titlePicturePath(resource), TITLE_MAX_EDGE)
      if (title) {
        const files = statesOf(resource, began)
        const baked = { ...title, isTitle: true, files }
        MapPreview._cache.set(this._cacheKeyBase, baked)
        if (files) keepPicture(projectPath, { ...baked, files })
        this._showBaked(baked)
        return
      }
      const maps = Array.from(resource.maps.values()).flatMap(({ mapData }) => mapData ?? [])
      const map = pictureMap(maps, resource.data.startup?.initialMapId)
      if (!map) {
        this._loaded = true
        this.queue_draw()
        return
      }
      const sheets = await collectSheets(resource, map.spriteSets ?? [])
      // Of all maps: a change of any of them can make another one the picture.
      this._setSource(map, sheets, statesOf(resource, began))
    } catch (error) {
      console.warn('[MapPreview] Failed to render preview:', error)
      this._loaded = true
    }
  }

  /**
   * Render the preview from an **already-loaded** project resource.
   * Avoids a second filesystem trip when the host (atlas view, scene
   * inspector) has already parsed the project file.
   *
   * Pass a specific `mapId` to render a non-default map; otherwise
   * the project's first map is used. A cache hit (same map content)
   * paints immediately.
   */
  async setFromResource(resource: GameProjectResource, mapId?: string): Promise<void> {
    const map = mapId ? resource.maps.get(mapId) : Array.from(resource.maps.values())[0]
    await this.setFromMap(resource, map?.mapData)
  }

  /** The same for a map that is not in the project, drawn with the sheets of it. */
  async setFromMap(resource: GameProjectResource, mapData: MapData | undefined): Promise<void> {
    try {
      if (!mapData) {
        this._loaded = true
        this.queue_draw()
        return
      }
      // A bake without a picture must not outlive the picture's return.
      const missing = [
        ...resource.missingPictures().map((picture) => picture.spriteSetId),
        // Deleted from the game, and it can come back.
        ...(mapData.spriteSets ?? []).flatMap(({ id }) => (resource.spriteSets.has(id) ? [] : [id])),
      ]
      this._cacheKeyBase = `map:${resource.path}:${mapData.id}:${fingerprintMapData(mapData)}:${missing}`
      const cacheKey = this._cacheKey()
      const cached = cacheKey ? MapPreview._cache.get(cacheKey) : undefined
      if (cached) {
        this._showBaked(cached)
        return
      }
      this._setSource(mapData, await collectSheets(resource, mapData.spriteSets ?? []))
    } catch (error) {
      console.warn('[MapPreview] Failed to render preview:', error)
      this._loaded = true
    }
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const width = this.get_width()
    const height = this.get_height()
    if (width <= 0 || height <= 0) return

    const hasMap = this._loaded && this._mapWidth > 0 && this._mapHeight > 0
    const background = new Graphene.Rect()
    background.init(0, 0, width, height)
    snapshot.append_color(this._hasAccent ? this._accentColor : this._paleColour(), background)

    if (!hasMap) return

    const fit = destRect(width, height, this._mapWidth, this._mapHeight, this._isTitle)
    const dest = new Graphene.Rect()
    dest.init(fit.x, fit.y, fit.w, fit.h)

    if (this._baked) {
      // A title picture reaches over the card, and its ground with it.
      if (this._isTitle) snapshot.push_clip(background)
      // Behind the holes of a map, which are black in the game too.
      if (!this._hasAccent) snapshot.append_color(this._accentColor, dest)
      const filter = this._isTitle ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST
      snapshot.append_scaled_texture(this._baked, filter, dest)
      this._drawTint(snapshot, dest)
      if (this._isTitle) snapshot.pop()
      return
    }

    // Bake not ready: show the map's own room colour as a stand-in.
    // Individual tiles are NEVER painted here — for the big ported
    // worlds that node tree is millions of GI calls. The queued bake
    // repaints us when its texture lands.
    if (this._mapBackground) snapshot.append_color(this._mapBackground, dest)
    if (this._source) MapPreview._enqueue(this)
  }

  /** Beside the map and until it is read. A dark box says that something is broken, or that the map is black. */
  private _paleColour(): Gdk.RGBA {
    const colour = this.get_color()
    colour.alpha = PALE_ALPHA
    return colour
  }

  private _drawTint(snapshot: Gtk.Snapshot, dest: Graphene.Rect): void {
    if (!this._tint) return
    const { r, g, b, a } = this._tint
    if (a > 0) snapshot.append_color(new Gdk.RGBA({ red: r / 255, green: g / 255, blue: b / 255, alpha: a }), dest)
  }

  /** Full LRU key for the current content. */
  private _cacheKey(): string | null {
    return buildCacheKey(this._cacheKeyBase)
  }

  /** Paint a cached bake without rebuilding anything. */
  private _showBaked(baked: BakedPreview): void {
    this._baked = baked.texture
    this._mapWidth = baked.mapWidth
    this._mapHeight = baked.mapHeight
    this._isTitle = baked.isTitle === true
    this._loaded = true
    this.queue_draw()
  }

  private _readBackground(mapData: MapData): void {
    this._mapBackground = null
    if (mapData.backgroundColor) {
      const rgba = new Gdk.RGBA()
      if (rgba.parse(mapData.backgroundColor)) this._mapBackground = rgba
    }
  }

  /** Adopt fresh map content and queue its bake. */
  private _setSource(mapData: MapData, ranges: SheetRange[], files: FileStates | null = null): void {
    this._mapWidth = mapData.columns * mapData.tileWidth
    this._mapHeight = mapData.rows * mapData.tileHeight
    this._readBackground(mapData)
    this._source = { mapData, ranges, files }
    this._loaded = true
    this._isTitle = false
    this._baked = null // content changed → re-bake
    MapPreview._enqueue(this)
    this.queue_draw()
  }

  /** Rasterise once, publish to the cache, drop the ops. Yields between two pieces of the work. */
  private *_runBake(): Generator<void, void> {
    const source = this._source
    if (this._baked || !source) return
    const cacheKey = this._cacheKey()
    // Another preview of the same map was ahead in the queue. Not for a whole
    // project: its key says nothing about the content, which was just read anew.
    const same = cacheKey?.startsWith('map:') ? MapPreview._cache.get(cacheKey) : undefined
    if (same) {
      this._showBaked(same)
      return
    }
    let texture: Gdk.Texture | null = null
    try {
      texture = yield* this._bakeTexture()
    } catch (error) {
      // Disposed widget or renderer hiccup — leave unbaked; a later
      // snapshot re-queues us if the widget is still alive.
      console.warn('[MapPreview] Bake failed:', error)
      return
    }
    // Edited between two pieces: the new content is in the queue already.
    if (!texture || this._source !== source || this._baked) return
    this._baked = texture
    if (cacheKey) {
      const { files } = source
      const baked = { texture, mapWidth: this._mapWidth, mapHeight: this._mapHeight }
      MapPreview._cache.set(cacheKey, { ...baked, files })
      if (files && cacheKey.startsWith(PROJECT_KEY))
        keepPicture(cacheKey.slice(PROJECT_KEY.length), { ...baked, files })
    }
    this.queue_draw()
  }

  /** Whole map, longest texture edge capped. */
  private *_bakeTexture(): Generator<void, Gdk.Texture | null> {
    const renderer = this.get_native()?.get_renderer()
    if (!renderer || !this._source || !this._mapWidth || !this._mapHeight) return null
    const map = { width: this._mapWidth, height: this._mapHeight }
    const scale = fitBakeScale(map.width, map.height, BAKE_MAX_EDGE)
    const region = wholeMap(map.width, map.height, scale)
    const { left, top } = mapPixelRect(this._source.mapData)
    const placement = { scale, offsetXMapPx: -left, offsetYMapPx: -top, region }
    const background = this._mapBackground
    const ops = buildDrawOps(this._source.mapData, this._source.ranges)
    yield
    return yield* renderInPieces(renderer, ops, placement, map, background)
  }
}

GObject.type_ensure(MapPreview.$gtype)
