import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'
import {
  AtlasCanvas,
  AtlasOverview,
  buildPlayMenu,
  finishTyping,
  FloatingFab,
  FloatingZoom,
  MapSelectionBar,
  mapSelectionFacts,
  SAMPLE_SCENES,
  SAMPLE_TELEPORTS,
  type SampleScene,
  type SampleTeleport,
  severalCanPlay,
  SignalScope,
  worldFitsViewport,
  whenShown,
} from '@pixelrpg/gjs'

import type { ListMemory } from '../services/list-order.ts'
import { loadAtlasCamera, saveAtlasCamera } from '../services/atlas-camera-store.ts'
import { markersIn, type PlaceMarkers } from '../services/peer-places.ts'
import Template from './atlas-view.blp'
import { ResponsiveEditorView, type ResponsiveEditorViewSignals } from './responsive-editor-view.ts'
import { applyShellSidebarWidth, ShellSidebarHeader } from './shell-sidebar-header.ts'
import { MapSidebar, type MapSoundOptions } from './world/map-sidebar.ts'

GObject.type_ensure(ShellSidebarHeader.$gtype)
GObject.type_ensure(MapSidebar.$gtype)
GObject.type_ensure(AtlasCanvas.$gtype)
GObject.type_ensure(MapSelectionBar.$gtype)
GObject.type_ensure(FloatingFab.$gtype)
GObject.type_ensure(FloatingZoom.$gtype)
GObject.type_ensure(AtlasOverview.$gtype)

/** Phone: the selection pill floats above the zoom pill / FAB row. */
const PHONE_PILL_LIFT_PX = 72
/** What stays free between it and the selected card: the label of a line below that card has room there. */
const PHONE_PILL_GAP_PX = 44
const WIDE_PILL_LIFT_PX = 12
/** Past the round zoom button at the start of the lower edge. */
const BESIDE_ZOOM_PX = 68

/**
 * Typed view of the signals {@link AtlasView} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface AtlasViewSignals extends ResponsiveEditorViewSignals {
  'scene-opened': (sceneId: string) => void
  'scene-selected': (sceneId: string) => void
  'scene-deselected': () => void
  'scene-moved': (sceneId: string, x: number, y: number) => void
  'map-renamed': (mapId: string, name: string) => void
  'map-music-changed': (mapId: string, soundId: string) => void
  'map-mood-changed': (mapId: string, mood: string) => void
  'door-retargeted': (mapId: string, placementId: string, targetMapId: string, tileX: number, tileY: number) => void
}

/**
 * Maker-app **World** view — the atlas canvas beside a {@link MapSidebar}
 * (REDESIGN.md § 4.2, S1.4): the shared shell header, the list of maps
 * and the selected map's details. Wide, the sidebar is a pinned column
 * (F9 hides it); on phone it is an overlay and the bottom-centre
 * {@link MapSelectionBar} stays as the selection's contextual bar.
 *
 * Destinations switch from the sidebar header's `Adw.ViewSwitcher`
 * (wide) or the window's `Adw.ViewSwitcherBar` (phone). A fitted atlas
 * camera re-fits itself when the sidebar changes the canvas size.
 *
 * Emits `scene-opened::<id>` so the application window can swap to the
 * map editor.
 */
export class AtlasView extends ResponsiveEditorView {
  declare _atlas: AtlasCanvas
  declare _selection_bar: MapSelectionBar
  declare _maps_button: Gtk.Button
  declare _canvas_bin: Adw.BreakpointBin
  declare _preview_zoom: FloatingZoom
  declare _new_map_pill: Gtk.Box
  declare _play_fab: FloatingFab
  declare _new_map_button: Gtk.Button
  declare _atlas_overview: AtlasOverview
  declare _overview_frame: Adw.Bin
  declare _split: Adw.OverlaySplitView
  declare _shell_header: ShellSidebarHeader
  declare _map_sidebar: MapSidebar
  declare _content_header: Adw.HeaderBar

  private signals = new SignalScope()
  private _scenes: SampleScene[] = SAMPLE_SCENES
  private _teleports: SampleTeleport[] = SAMPLE_TELEPORTS
  /**
   * Path of the project whose camera {@link _saveCamera} writes — the
   * key the camera store is indexed by. `null` while the demo world is
   * showing, which has no project to remember a camera for.
   */
  private _projectPath: string | null = null
  static {
    GObject.registerClass(
      {
        GTypeName: 'AtlasView',
        Template,
        InternalChildren: [
          'split',
          'shell_header',
          'map_sidebar',
          'content_header',
          'canvas_bin',
          'maps_button',
          'view_switcher',
          'atlas',
          'selection_bar',
          'preview_zoom',
          'new_map_pill',
          'play_fab',
          'new_map_button',
          'atlas_overview',
          'overview_frame',
        ],
        // show-inspector / inspector-collapsed / compact / full-view are
        // inherited from ResponsiveEditorView.
        Signals: {
          'scene-opened': { param_types: [GObject.TYPE_STRING] },
          'scene-selected': { param_types: [GObject.TYPE_STRING] },
          'scene-deselected': { param_types: [] },
          'scene-moved': {
            param_types: [GObject.TYPE_STRING, GObject.TYPE_INT, GObject.TYPE_INT],
          },
          'map-renamed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          'map-music-changed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          'map-mood-changed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          // Forwarded straight from the canvas: the window owns the
          // write, because it needs the door's map open to issue it.
          'door-retargeted': {
            param_types: [
              GObject.TYPE_STRING,
              GObject.TYPE_STRING,
              GObject.TYPE_STRING,
              GObject.TYPE_INT,
              GObject.TYPE_INT,
            ],
          },
        },
      },
      AtlasView,
    )
  }

  declare connect: GObject.SignalMethods<this, AtlasViewSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, AtlasViewSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, AtlasViewSignals>['emit']

  constructor() {
    super()
    this._homeHeaderEnd()
    this._atlas.setWorld(this._scenes, this._teleports)
    this._preview_zoom.setZoom(this._atlas.zoom)
    // The atlas is the only view with a fit target, so it opts the
    // shared zoom pill into showing the Fit button.
    this._preview_zoom.showFit = true
    this._atlas.fit()
    applyShellSidebarWidth(this._split)
    this._selection_bar.set_visible(this.compact)
  }

  /**
   * The sidebar's visibility, for `win.toggle-map-sidebar`. Wide it is
   * the pinned column (F9); collapsed it is the overlay.
   */
  get sidebarSplit(): Adw.OverlaySplitView {
    return this._split
  }

  /** The sidebar is up as a phone overlay (what back dismisses). */
  get sidebarOverlayOpen(): boolean {
    return this._split.get_collapsed() && this._split.get_show_sidebar()
  }

  /** The bar with the picked map, which a phone has above the canvas. */
  get mapBar(): MapSelectionBar {
    return this._selection_bar
  }

  closeSidebarOverlay(): void {
    this._split.set_show_sidebar(false)
  }

  override setPlayers(players: number): void {
    super.setPlayers(players)
    this._play_fab.menuModel = buildPlayMenu(false, players)
    this._play_fab.showMenu = severalCanPlay(players)
  }

  protected override _onCompactChanged(): void {
    this._fitPage()
  }

  protected override _onLowChanged(): void {
    this._fitPage()
  }

  protected override _onInspectorCollapsedChanged(): void {
    this._fitPage()
  }

  /** Whether the maps are a drawer: on a phone, held either way. */
  private get _hasDrawer(): boolean {
    return this.inspectorCollapsed || this.low
  }

  /** One place for all three, for a phone on its side with large letters is `compact` and `low` at once. */
  private _fitPage(): void {
    const isSmall = this.compact || this.low
    this._fitDrawer()
    this._shell_header.compact = isSmall
    this._maps_button.set_visible(isSmall)
    this._content_header.set_show_title(this.low && !this.compact)
    // The sidebar's details group replaces the bar on wide.
    this._selection_bar.set_visible(isSmall)
    this._selection_bar.set_margin_bottom(this.compact ? PHONE_PILL_LIFT_PX : WIDE_PILL_LIFT_PX)
    // In a low window it lies in the row of the buttons, right of the zoom: above them it would cover the maps.
    const isInRow = this.low && !this.compact
    this._selection_bar.set_halign(isInRow ? Gtk.Align.START : Gtk.Align.CENTER)
    this._selection_bar.set_margin_start(isInRow ? BESIDE_ZOOM_PX : 0)
    // One round button like the zoom's across from it.
    this._new_map_pill.set_css_classes(isSmall ? [] : ['toolbar', 'osd'])
    this._new_map_button.set_css_classes(isSmall ? ['osd', 'circular'] : ['flat'])
    const size = isSmall ? 44 : -1
    this._new_map_button.set_size_request(size, size)
    this._fitZoom()
    this._reserveForBar()
  }

  /** One button wherever "New map" is one, too: the whole pill reaches under it. */
  private _fitZoom(): void {
    this._preview_zoom.compact = this.compact || this.low || this._canvas_bin.get_current_breakpoint() !== null
  }

  private _fitDrawer(): void {
    const isDrawer = this._hasDrawer
    if (this._split.get_collapsed() === isDrawer) return
    this._split.set_collapsed(isDrawer)
    // `sp` grows with the letters, and a drawer keeps its room free even while it is shut: with large
    // ones the page would be wider than the phone, and Play would lie over the edge.
    this._split.set_sidebar_width_unit(isDrawer ? Adw.LengthUnit.PX : Adw.LengthUnit.SP)
    // `pin-sidebar` stops libadwaita flipping the sidebar itself, so the
    // overlay starts closed on phone and the column reopens on wide.
    this._split.set_show_sidebar(!isDrawer)
  }

  private _reserveForBar(): void {
    const { barHeight: height } = this._selection_bar
    const lift = this._selection_bar.get_margin_bottom()
    const isOverMap = (this.compact || this.low) && height > 0
    this._atlas.bottomReserve = isOverMap ? lift + height + PHONE_PILL_GAP_PX : 0
  }

  /**
   * "Roster chip · ⋯" stand on the page and not on the column of maps: on a
   * phone that is a drawer, and closed it would hide the way out of the game.
   */
  private _homeHeaderEnd(): void {
    const { header, rosterChip, projectMenu } = this._shell_header
    header.remove(projectMenu)
    header.remove(rosterChip)
    this._content_header.pack_end(projectMenu)
    this._content_header.pack_end(rosterChip)
  }

  protected override _onFullViewChanged(_fullView: boolean): void {
    // Things are a Full-view fact, so every row's caption changes with
    // the tier (the selection bar re-derives its own).
    this._map_sidebar.setFullView(_fullView)
  }

  /** Re-sync the overview minimap's scene rects + viewport frame from the canvas. */
  private _refreshOverview(): void {
    const { width, height } = this._atlas.contentSize
    this._atlas_overview.setContent(this._atlas.sceneRects(), width, height)
    const vp = this._atlas.viewportRect()
    this._atlas_overview.setViewport(vp.x, vp.y, vp.w, vp.h)
    // A world that already fits the canvas needs no map of itself, and
    // on phone widths the OSD would eat a third of the canvas
    // (REDESIGN.md § 4.2) — there the pinch gesture is the only camera.
    // The test is the cards' own bounding box against the viewport, not
    // the surface: the surface always carries padding on every side, so
    // measuring it would keep the minimap up for every world there is.
    const fits = worldFitsViewport(this._atlas.sceneRects(), { w: vp.w, h: vp.h })
    this._overview_frame.set_visible(!fits && !this._hasDrawer)
  }

  /**
   * Zoom out until the whole world fits, then centre it (the Fit
   * affordance). The window routes `win.atlas-fit` here while the atlas
   * is visible.
   */
  fitAtlas(): void {
    this._atlas.fit()
  }

  /** Where the order of the maps is kept. */
  set listMemory(memory: ListMemory) {
    this._map_sidebar.head.memory = memory
  }

  /** `pages`: where something can be brought back. */
  showDeleted(pages: ReadonlySet<string>): void {
    this._map_sidebar.showDeleted(pages)
  }

  /** Show a map that is back, or new, where it lies, also where the list covers it. */
  showReturned(id: string): void {
    this.focusScene(id)
    if (this._split.get_collapsed()) this._split.set_show_sidebar(false)
  }

  /** Where the card of a new map goes: where one looks, or beside another map. `null` when nothing was drawn yet. */
  placeFor(scene: SampleScene, beside: string | null): { x: number; y: number } | null {
    return this._atlas.placeFor(scene, beside)
  }

  /**
   * Select one map's card and centre the camera on it — where back from
   * the map editor lands (REDESIGN.md § 3.4, step 5). The zoom the user
   * left behind is kept; only the scroll offset moves. Unknown ids leave
   * the camera where it is.
   */
  focusScene(id: string): void {
    if (!this._scenes.some((scene) => scene.id === id)) return
    this._atlas.selectedId = id
    this._refreshSelectedScene(id)
    this._atlas.focusScene(id)
  }

  /**
   * Step the atlas camera zoom (the window routes `win.zoom-in/out`
   * here while the atlas is the visible view).
   *
   * The delta is applied as a RATIO, not an offset: the camera spans
   * 10 %–400 %, so the engine editor's flat ±0.2 would be one click from
   * end to end down at the bottom and a rounding error at the top.
   */
  stepZoom(delta: number): void {
    const factor = 1 + Math.abs(delta)
    this.setZoom(delta >= 0 ? this._atlas.zoom * factor : this._atlas.zoom / factor)
  }

  /** Absolute camera zoom; mirrors the value into the OSD pill. */
  setZoom(zoom: number): void {
    this._atlas.setZoom(zoom)
  }

  /** Back to 100 % (`win.zoom-reset` in the atlas). */
  resetZoom(): void {
    this.setZoom(1)
  }

  /**
   * Remember where the user is looking, so reopening this project lands
   * on the same view. No-op for the demo world and while the canvas has
   * no allocation yet (a zero-sized viewport would persist a camera the
   * user never chose).
   *
   * An untouched, still-fitted atlas is stored as `null`, which forgets
   * any earlier entry: a fit is only valid for the window size it was
   * computed at, so the next session should re-fit rather than restore a
   * zoom that no longer fills the window.
   */
  private _saveCamera(): void {
    if (!this._projectPath) return
    const { h } = this._atlas.adjustments
    if (h.page_size <= 0) return
    saveAtlasCamera(this._projectPath, this._atlas.isFitted ? null : this._atlas.camera)
  }

  /**
   * Replace the demo world with a real project's data. Optionally pass
   * the loaded `GameProjectResource` so the atlas cards can render real
   * tile previews of each map, and the project's path so its camera can
   * be remembered across sessions.
   */
  /** Dots on the map cards: who is editing which map right now. */
  override setPeerMarkers(markers: PlaceMarkers): void {
    const here = markersIn(markers, 'map')
    this._atlas.setPeerMarkers(here)
    this._map_sidebar.setPeerMarkers(here)
  }

  setWorld(
    scenes: SampleScene[],
    teleports: SampleTeleport[],
    projectResource: GameProjectResource | null = null,
    projectPath: string | null = null,
  ): void {
    // Switching projects: bank the outgoing one's camera before the
    // path changes, or it is lost. A reload of the SAME project (a map
    // added, renamed, deleted) keeps its camera below instead.
    if (this._projectPath && this._projectPath !== projectPath) this._saveCamera()
    // Read the live camera before the canvas re-lays out, so a reload
    // of the same project resumes from where the user actually was
    // rather than from a clamped intermediate.
    const sameProject = projectPath !== null && this._projectPath === projectPath
    // A still-fitted camera is not worth resuming — re-fitting also
    // takes the new map into account, which a restore would crop out.
    const current = this._atlas.isFitted ? null : this._atlas.camera
    this._scenes = scenes
    this._teleports = teleports
    this._projectPath = projectPath
    this._atlas.setWorld(scenes, teleports, projectResource)
    const startMapId = projectResource?.data?.startup?.initialMapId ?? null
    this._atlas.setStartMapId(startMapId)
    this._map_sidebar.setWorld(scenes, teleports, projectResource, startMapId)
    // The selected card survives a reload of the same project, so the
    // bar is re-derived rather than cleared — a map renamed or resized
    // under the selection updates in place.
    this._refreshSelection()
    // Reopen a project where the user left it; a project seen for the
    // first time opens fitted so every map is reachable at once,
    // instead of the old 200 % top-left dump that ran off-viewport.
    // A same-project reload must not yank the camera either.
    const remembered = sameProject ? current : projectPath ? loadAtlasCamera(projectPath) : null
    if (remembered) this._atlas.restoreCamera(remembered)
    else this._atlas.fit()
    this._refreshOverview()
  }

  /**
   * Push whatever the canvas currently has selected into the
   * selection bar. Reads `selectedId` from the canvas rather than
   * taking an id, so it is equally correct after a selection, after a
   * project reload and right after a bar is attached.
   */
  /** Where the sidebar's music row reads the sound bank and plays previews. */
  set soundOptions(source: MapSoundOptions | null) {
    this._map_sidebar.soundOptions = source
  }

  /** The music of `mapId` changed outside the sidebar row. */
  refreshMusic(mapId: string): void {
    this._map_sidebar.refreshMusic(mapId)
  }

  /** A map's mood or the game systems changed outside the sidebar row. */
  refreshMood(): void {
    this._map_sidebar.refreshMood()
  }

  /**
   * Re-read the music row once the project store has the project: a selection
   * kept from the last opening was drawn before that, from an empty sound bank.
   */
  refreshSelectedMusic(): void {
    this.refreshMusic(this._atlas.selectedId)
  }

  private _refreshSelection(): void {
    const id = this._atlas.selectedId
    const scene = id ? (this._scenes.find((s) => s.id === id) ?? null) : null
    const facts = scene ? mapSelectionFacts(scene, this._teleports) : null
    this._selection_bar.setMap(scene?.name ?? null, facts)
    this._reserveForBar()
    this._map_sidebar.setSelected(scene?.id ?? null)
  }

  /**
   * Shared selection write — used by both `scene-selected` (click) and
   * `scene-drag-began` (drag-start). Refreshes the selection bars and
   * forwards the selection upward to the application window.
   */
  private _refreshSelectedScene(id: string): void {
    this._refreshSelection()
    this.emit('scene-selected', id)
  }

  vfunc_map(): void {
    super.vfunc_map()
    this.signals.connect(this._atlas, 'scene-selected', (_a: AtlasCanvas, id: string) => {
      this._refreshSelectedScene(id)
      this._atlas.revealAboveBottom(id)
    })
    this.signals.connect(this._atlas, 'scene-deselected', () => {
      this._refreshSelection()
      this.emit('scene-deselected')
    })
    this.signals.connect(this._atlas, 'scene-drag-began', (_a: AtlasCanvas, id: string) => {
      // Drag-start IS a selection: the bar should name the card the
      // user has picked up, so dropping it somewhere and then hitting
      // Open acts on the map they just moved.
      this._refreshSelectedScene(id)
    })
    this.signals.connect(this._atlas, 'scene-opened', (_a: AtlasCanvas, id: string) => {
      this.emit('scene-opened', id)
    })
    this.signals.connect(this._atlas, 'scene-moved', (_a: AtlasCanvas, id: string, x: number, y: number) => {
      this.emit('scene-moved', id, x, y)
      // It may have been put down under the bar that came up with the drag.
      this._atlas.revealAboveBottom(id)
    })
    this.signals.connect(
      this._atlas,
      'door-retargeted',
      (_a: AtlasCanvas, mapId: string, placementId: string, targetMapId: string, tileX: number, tileY: number) => {
        this.emit('door-retargeted', mapId, placementId, targetMapId, tileX, tileY)
      },
    )
    // Zoom reached by pinch, Ctrl+scroll or Fit — mirror it into the
    // OSD pill's percentage label. Pans do not change it.
    this.signals.connect(this._atlas, 'camera-changed', () => {
      this._preview_zoom.setZoom(this._atlas.zoom)
      this._refreshOverview()
    })
    // Overview minimap: redraw scene rects when the world changes, and
    // track the viewport frame as the user pans/scrolls.
    this.signals.connect(this._atlas, 'world-changed', () => this._refreshOverview())
    const { h, v } = this._atlas.adjustments
    this.signals.connect(h, 'value-changed', () => this._refreshOverview())
    this.signals.connect(v, 'value-changed', () => this._refreshOverview())
    this.signals.connect(h, 'notify::page-size', () => this._refreshOverview())
    this.signals.connect(v, 'notify::page-size', () => this._refreshOverview())
    this.signals.connect(this._canvas_bin, 'notify::current-breakpoint', () => this._fitZoom())
    this._fitZoom()
    this.signals.connect(this._split, 'notify::show-sidebar', () => {
      if (!this._split.get_collapsed() || !this._split.get_show_sidebar()) return
      whenShown(this._map_sidebar, () => this._map_sidebar.opened(), GLib.PRIORITY_HIGH_IDLE)
    })
    this.signals.connect(this._map_sidebar, 'map-selected', (_s: MapSidebar, id: string) => {
      // Picking a map centres its card and, on phone, closes the overlay.
      this.focusScene(id)
      if (this._split.get_collapsed()) this._split.set_show_sidebar(false)
    })
    this.signals.connect(this._map_sidebar, 'map-menu-requested', (_s: MapSidebar, id: string) => {
      this._atlas.selectedId = id
      this._refreshSelectedScene(id)
    })
    this.signals.connect(this._map_sidebar, 'map-opened', (_s: MapSidebar, id: string) => {
      this.emit('scene-opened', id)
    })
    this.signals.connect(this._map_sidebar, 'map-music-changed', (_s: MapSidebar, id: string, soundId: string) => {
      this.emit('map-music-changed', id, soundId)
    })
    this.signals.connect(this._map_sidebar, 'map-mood-changed', (_s: MapSidebar, id: string, mood: string) => {
      this.emit('map-mood-changed', id, mood)
    })
    this.signals.connect(this._map_sidebar, 'map-renamed', (_s: MapSidebar, id: string, name: string) => {
      this.emit('map-renamed', id, name)
    })
    this._refreshOverview()
  }

  vfunc_unmap(): void {
    // While somebody still listens.
    finishTyping(this)
    // Leaving the World view (to the map editor, to Cast, or closing the
    // window) is the moment the camera is final. Saving on every pan
    // would write the store dozens of times a second.
    this._saveCamera()
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }
}

GObject.type_ensure(AtlasView.$gtype)
