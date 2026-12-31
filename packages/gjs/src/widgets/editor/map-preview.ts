import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { GameProjectResource, type MapData, type MoodColour, mapPixelRect } from '@pixelrpg/engine'
import { SignalScope } from '../../utils/signal-scope.ts'
import { BakeCache } from './bake-cache.ts'
import { bakes } from './bakes.ts'
import { MapDetail } from './map-detail.ts'
import { sheetsOf } from './map-detail.sheets.ts'
import { collectSheets, renderInPieces, wholeMap } from './map-preview.bake.ts'
import { keepPicture, keptPicture } from './map-preview.disk.ts'
import { areUnchanged, type FileStates, statesOf } from './map-preview.files.ts'
import { pictureMap } from './map-preview.picture.ts'
import { buildDrawOps, type SheetRange } from './map-preview.ops.ts'
import { destRect, fitBakeScale, type MapRect } from './map-preview.geometry.ts'
import { titlePicturePath, titleTexture } from './map-preview.title.ts'

/** A finished picture of a whole game, kept so widget rebuilds don't read it again. */
interface BakedPreview {
  texture: Gdk.Texture
  mapWidth: number
  mapHeight: number
  /** The title picture of the game: no tiles, so it is made smaller smoothly. */
  isTitle?: boolean
  /** Of a whole project read from disk: it need not be read again while these stay as they are. */
  files: FileStates | null
}

/** Cap of the longest edge of a game's picture: it stands on a card or in a row, and is kept on disk. */
const BAKE_MAX_EDGE = 512
/** A title picture fills its card, and the widest one is 720. */
const TITLE_MAX_EDGE = 768

/** How much of the text's colour is in the room around a map. */
const PALE_ALPHA = 0.06

/** Pictures of games kept across widget rebuilds (≤512px ≈ ≤1 MB each). */
const BAKE_CACHE_MAX = 48

/**
 * The picture of a map, scaled into whatever size the widget has: the scene cards of the World, rows and
 * dialogs. On the cards of the start page it is the picture of a whole game, its title picture if it has one.
 *
 * Why a custom widget instead of an `Engine`: each `Engine` would spin up its own Excalibur runtime + GL
 * context, which is wasteful for a picture that stands still.
 *
 * - The widget never paints single tiles: a large world has more than 100,000 of them. What it draws are finished
 *   textures, made at idle time in turns of a few milliseconds (`bakes.ts`), while the window answers and draws.
 * - A map of an open project ({@link setFromResource}) is a `MapDetail`: pieces as fine as the screen, only of
 *   what is seen ({@link setSeen}), anew only where the map was edited.
 * - A game read from disk ({@link loadProject}) is one texture of at most {@link BAKE_MAX_EDGE}, also kept on
 *   disk for the next start (`map-preview.disk.ts`).
 * - Until there is a picture the widget is pale, or has the colour its host chose, with the map's own
 *   `backgroundColor`.
 */
export class MapPreview extends Gtk.Widget {
  /** Pictures of whole games by their path. */
  private static _cache = new BakeCache<BakedPreview>(BAKE_CACHE_MAX)

  /** The map of an open project, else `null`. */
  private _detail: MapDetail | null = null
  private _seen: MapRect | null | undefined
  /** Counts what was asked for: only the last of it is shown. */
  private _asked = 0
  private readonly _signals = new SignalScope()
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
  /** The game whose picture this is, else `null`. */
  private _projectPath: string | null = null
  private readonly _bakeJob = { rank: 1, bake: () => this._runBake() }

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
   * part of its pieces, so previews of one map in several moods share them.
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
    this._asked++
    this._detail?.setShown(false)
    this._detail = null
    this._projectPath = projectPath
    const cached = MapPreview._cache.get(projectPath) ?? keptPicture(projectPath)
    if (cached) {
      MapPreview._cache.set(projectPath, cached)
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
        MapPreview._cache.set(projectPath, baked)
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
   * Show a map of a project that is open already, the first one without a `mapId`. Called again after an edit it
   * makes only the changed pieces anew, and shows the old ones until those are ready.
   */
  async setFromResource(resource: GameProjectResource, mapId?: string): Promise<void> {
    const map = mapId ? resource.maps.get(mapId) : Array.from(resource.maps.values())[0]
    await this.setFromMap(resource, map?.mapData)
  }

  /** The same for a map that is not in the project, drawn with the sheets of it. */
  async setFromMap(resource: GameProjectResource, mapData: MapData | undefined): Promise<void> {
    const asked = ++this._asked
    try {
      const sheets = mapData && (await sheetsOf(resource, mapData.spriteSets ?? []))
      if (asked !== this._asked) return
      if (mapData && sheets) {
        this._showMap(mapData, sheets)
        return
      }
      this._loaded = true
      this.queue_draw()
    } catch (error) {
      console.warn('[MapPreview] Failed to render preview:', error)
      this._loaded = true
    }
  }

  private _showMap(mapData: MapData, sheets: Awaited<ReturnType<typeof sheetsOf>>): void {
    this._baked = null
    this._source = null
    this._isTitle = false
    this._loaded = true
    this._adoptMap(mapData)
    if (!this._detail) {
      this._detail = new MapDetail(() => this.queue_draw())
      this._detail.setShown(this.get_mapped())
      if (this._seen !== undefined) this._detail.setSeen(this._seen)
    }
    this._detail.setMap(mapData, sheets, this._mapBackground)
  }

  /**
   * Which part of the map the window shows, in parts of 1 from its upper left; `null` for none of it. Only that is
   * made as fine as the screen. A host that never says so gets all of it.
   */
  setSeen(seen: MapRect | null): void {
    this._seen = seen
    this._detail?.setSeen(seen)
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._detail?.setShown(true)
    const surface = this.get_native()?.get_surface()
    // How fine it has to be depends on it.
    if (surface) this._signals.connect(surface, 'notify::scale', () => this.queue_draw())
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    this._detail?.setShown(false)
    super.vfunc_unmap()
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

    // An edit can have changed the size, and the picture from before is still there.
    const map = this._detail?.size ?? { width: this._mapWidth, height: this._mapHeight }
    const fit = destRect(width, height, map.width, map.height, this._isTitle)
    const dest = new Graphene.Rect()
    dest.init(fit.x, fit.y, fit.w, fit.h)

    if (this._detail) {
      // Behind the holes of a map; before there is a picture its own colour stands in for it.
      const ground = this._detail.size ? !this._hasAccent && this._accentColor : this._mapBackground
      if (ground) snapshot.append_color(ground, dest)
      this._detail.draw(snapshot, fit, this.get_native()?.get_surface()?.get_scale() ?? 1)
      if (this._detail.size) this._drawTint(snapshot, dest)
      return
    }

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

    // Nothing is ready yet: the map's own colour stands in for it.
    if (this._mapBackground) snapshot.append_color(this._mapBackground, dest)
    if (this._source) bakes.add(this._bakeJob)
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

  /** Paint a cached bake without rebuilding anything. */
  private _showBaked(baked: BakedPreview): void {
    this._baked = baked.texture
    this._mapWidth = baked.mapWidth
    this._mapHeight = baked.mapHeight
    this._isTitle = baked.isTitle === true
    this._loaded = true
    this.queue_draw()
  }

  private _adoptMap(mapData: MapData): void {
    this._mapWidth = mapData.columns * mapData.tileWidth
    this._mapHeight = mapData.rows * mapData.tileHeight
    const colour = new Gdk.RGBA()
    this._mapBackground = mapData.backgroundColor && colour.parse(mapData.backgroundColor) ? colour : null
  }

  /** Adopt the map that stands for a game and queue its picture. */
  private _setSource(mapData: MapData, ranges: SheetRange[], files: FileStates | null = null): void {
    this._adoptMap(mapData)
    this._source = { mapData, ranges, files }
    this._loaded = true
    this._isTitle = false
    this._baked = null
    bakes.add(this._bakeJob)
    this.queue_draw()
  }

  /** Rasterise once, publish to the cache, drop the ops. Yields between two pieces of the work. */
  private *_runBake(): Generator<void, void> {
    const source = this._source
    if (this._baked || !source) return
    let texture: Gdk.Texture | null = null
    try {
      texture = yield* this._bakeTexture()
    } catch (error) {
      // Disposed widget or renderer hiccup — leave unbaked; a later
      // snapshot re-queues us if the widget is still alive.
      console.warn('[MapPreview] Bake failed:', error)
      return
    }
    // Read anew between two pieces: the new content is in the queue already.
    if (!texture || this._source !== source || this._baked) return
    this._baked = texture
    if (this._projectPath) {
      const { files } = source
      const baked = { texture, mapWidth: this._mapWidth, mapHeight: this._mapHeight, files }
      MapPreview._cache.set(this._projectPath, baked)
      if (files) keepPicture(this._projectPath, { ...baked, files })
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
