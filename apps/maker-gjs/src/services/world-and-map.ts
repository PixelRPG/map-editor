import type Adw from '@girs/adw-1'
import type Gio from '@girs/gio-2.0'
import Gtk from '@girs/gtk-4.0'
import { type Engine, KeyRepeat, type MapSpot, type SignalScope } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { installZoomActions, type ZoomActionsContext } from '../actions/zoom-actions.ts'
import type { AtlasView } from '../widgets/atlas-view.ts'
import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { EngineController } from './engine-controller.ts'
import { type BorderHint, MapPassage } from './map-passage.ts'
import type { MapPlaces } from './map-places.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import type { ViewRouter } from './view-router.ts'

export interface WorldAndMapHost {
  readonly window: Adw.ApplicationWindow
  readonly engines: EngineController
  readonly router: ViewRouter
  readonly scenes: SceneNavigator
  readonly places: MapPlaces
  /** The widgets, which are there once the window is made. */
  parts(): WorldAndMapParts
  projectPath(): string | null
  /** Paint and the place of the camera, before the engine goes on to another map. */
  saveEdits(): void
  /** Whether the map belongs to a run that somebody plays, here or from another device (`OwnRun.hasTheMap`). */
  isRunPlayed(): boolean
  /** Whether another map than the one that was open last may come now, see `BuildingInRun.mayOpen`. */
  mayOpen(mapId: string): boolean
}

export interface WorldAndMapParts {
  /** The pages, which lie over the map editor. */
  readonly pages: Gtk.Stack
  /** The pages of a game, which are one of the {@link pages}. */
  readonly shell: Adw.ViewStack
  readonly editor: SceneEditorView
  readonly atlas: AtlasView
  readonly hint: Gtk.Revealer
}

/**
 * How World and the map editor lie on each other, and the ways between the two:
 * zooming in and out, and back. The editor is below the pages for good, so that
 * a map can be drawn while World still covers it, see {@link MapPassage}, and so
 * that friends play on while somebody is on another page, see `MapBehind`.
 */
export class WorldAndMap {
  private _keys: KeyRepeat | null = null
  private readonly _passage: MapPassage

  constructor(private readonly _host: WorldAndMapHost) {
    const { engines, scenes, places } = _host
    this._passage = new MapPassage({
      canvas: () => _host.parts().atlas.canvas,
      engine: () => engines.engine,
      isWorldFree: () => this._isWorldFree(),
      isMapFree: () => this._isMapFree(),
      mayEnter: (mapId) => mapId === scenes.currentSceneId || _host.mayOpen(mapId),
      warmUp: async (mapId) => {
        const path = _host.projectPath()
        if (!path || !scenes.getScene(mapId)) return null
        const engine = engines.engine ? this._goOnTo(path, mapId) : engines.warmUp(path, mapId)
        // Only what is shown gets a canvas.
        this.layOut()
        return engine
      },
      letGo: () => {
        engines.letGo()
        this.layOut()
      },
      settled: () => this.layOut(),
      open: (mapId, spot) => {
        places.ask(mapId, spot)
        scenes.open(mapId)
        engines.engine?.swallowWheel()
      },
      leave: (spot) => this.leaveMap(spot),
      hint: (which) => this._hint(which),
    })
    engines.on('zoom-changed', (zoom) => this._passage.mapZoomed(zoom))
  }

  /** Put the map editor below the pages, once: children are drawn, and asked for a tap, in their order. */
  putBelow(): void {
    const { editor, pages } = this._host.parts()
    editor.insert_before(pages.get_parent() as Gtk.Overlay, pages)
  }

  start(signals: SignalScope): void {
    const { atlas, pages, shell } = this._host.parts()
    this._keys ??= new KeyRepeat(this._host.window)
    this._passage.start()
    signals.connect(atlas.canvas, 'camera-changed', () => this._passage.worldMoved())
    signals.connect(shell, 'notify::visible-child-name', () => this._passage.pageChanged(false))
    signals.connect(pages, 'notify::visible-child-name', () => {
      this._passage.pageChanged(this._host.router.currentView === 'map')
      this.layOut()
    })
    signals.connect(pages, 'notify::transition-running', () => this.layOut())
    this.layOut()
  }

  stop(): void {
    this._passage.stop()
  }

  /** The keys and buttons for the zoom, which lead from one page into the other. `sheet`: the tiles they mean instead. */
  installZoom(group: Gio.SimpleActionGroup, sheet: ZoomActionsContext['sheet']): void {
    const { engines, router, parts } = this._host
    installZoomActions(group, {
      targetsAtlas: () => router.currentView === 'world',
      sheet,
      isKeyHeld: () => this._keys?.isRepeating ?? false,
      stepAtlasZoom: (steps, held) => parts().atlas.stepZoom(steps, held),
      resetAtlasZoom: () => parts().atlas.resetZoom(),
      fitAtlas: () => parts().atlas.fitAtlas(),
      stepEngineZoom: (steps, held) => {
        engines.stepZoom(steps, held)
        const zoom = engines.getCameraZoom()
        if (zoom != null) parts().editor.setZoom(zoom)
      },
      resetEngineZoom: () => {
        engines.engine?.resetZoom()
        parts().editor.setZoom(engines.getCameraZoom() ?? 1)
      },
    })
  }

  /** The page one sees; for a map that is the editor below, not the empty page over it. */
  get shownPage(): Gtk.Widget | null {
    const { pages, shell, editor } = this._host.parts()
    const page = pages.get_visible_child_name()
    if (page === 'map') return editor
    return page === 'shell' ? shell.get_visible_child() : pages.get_visible_child()
  }

  /** Whether one page still fades into another. */
  get isFading(): boolean {
    return this._host.parts().pages.transition_running
  }

  /** Give a new engine its way out. */
  wire(engine: Engine): void {
    this._passage.wire(engine)
  }

  /** An engine that is up for a map one zooms towards has an older project now. */
  projectChanged(): void {
    this._passage.projectChanged()
  }

  /** Open a map at the spot of it somebody looks into in World, else where it was left. */
  openFromWorld(mapId: string): void {
    this._host.places.ask(mapId, this._host.parts().atlas.spotOf(mapId))
    this._host.scenes.open(mapId)
  }

  /**
   * Back to World from the map editor, with the atlas on the map just
   * left (REDESIGN.md § 3.4 step 5). Both gestures route here —
   * `win.back-to-atlas` (the editor's own back buttons, the MCP bridge,
   * `scripts/smoke/drive.py`) and `win.back` — so the header button and
   * `Esc` cannot land in different places.
   *
   * World keeps the zoom the user chose there; where the map has the same,
   * it does not move either. Whoever `zoomedOut` of the map from this spot
   * finds World in its place at once, and as large.
   */
  leaveMap(zoomedOut: MapSpot | null = null): void {
    const { scenes, engines, router } = this._host
    const { editor, atlas } = this._host.parts()
    editor.finishRound()
    const mapId = scenes.currentSceneId
    // Without a run the engine goes with the page.
    const spot = engines.engine?.currentMapId === mapId ? engines.engine.getSpot() : null
    router.setView('world', zoomedOut !== null)
    if (mapId) atlas.comeBack(mapId, zoomedOut ?? spot, zoomedOut !== null)
  }

  private _isWorldFree(): boolean {
    const { router, window } = this._host
    const isCovered = window.get_visible_dialog() || this._host.parts().atlas.sidebarOverlayOpen
    return router.currentView === 'world' && this._host.projectPath() !== null && !isCovered
  }

  private _isMapFree(): boolean {
    const { router, window, engines } = this._host
    const engine = engines.engine?.excalibur
    const isPlayed = engines.engine?.isPlayedHere()
    const isBusy = !engine || engine.isStroking() || engine.isDraggingThing() || isPlayed
    return router.currentView === 'map' && !isBusy && !window.get_visible_dialog()
  }

  /** Whoever builds in a run goes on to another map of its world, still below World. `null` when that did not open. */
  private async _goOnTo(path: string, mapId: string): Promise<Engine | null> {
    const { engines, saveEdits } = this._host
    if (engines.engine?.currentMapId !== mapId) {
      saveEdits()
      await engines.ensureForMap(path, mapId).catch((error) => console.warn('[WorldAndMap] No map ahead:', error))
    }
    return engines.engine?.currentMapId === mapId ? engines.engine : null
  }

  /**
   * The map editor is there on its page, for as long as another one fades over it, for a map that is on its way,
   * and for friends who play in the world below another page: only what is shown is drawn, and a world goes on with
   * the frames. Called also when who plays there changes.
   */
  layOut(): void {
    const { pages, editor } = this._host.parts()
    const { engines, isRunPlayed } = this._host
    const isOpen = pages.get_visible_child_name() === 'map'
    const isNeeded = engines.isWarm || this._passage.isEntering || (engines.engine !== null && isRunPlayed())
    editor.visible = isOpen || isNeeded || (editor.visible && pages.transition_running)
    // What lies below another page takes no key and no tap, and is not read out. After `visible`, which sets it, too.
    editor.update_state([Gtk.AccessibleState.HIDDEN], [!isOpen])
    editor.can_focus = isOpen
    editor.can_target = isOpen
    pages.can_target = !isOpen
  }

  private _hint(which: BorderHint | null): void {
    const { hint } = this._host.parts()
    const words = hint.child as Gtk.Label
    if (which) words.label = which === 'in' ? _('Zoom on to build here') : _('Zoom out to World')
    hint.reveal_child = which !== null
  }
}
