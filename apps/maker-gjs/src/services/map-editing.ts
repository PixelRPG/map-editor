import type Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type GObject from '@girs/gobject-2.0'
import { isLayerPlane, type LayerData, type LayerPlane } from '@pixelrpg/engine'
import type { Engine } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { installEditingActions } from '../actions/editing-actions.ts'
import { installInspectorActions } from '../actions/inspector-actions.ts'
import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { HandOnMap } from './hand-on-map.ts'
import type { HouseMoves } from './house-moves.ts'
import { nextLayerDraft } from './layer-draft.ts'
import type { MapPictures } from './map-pictures.ts'
import type { NewThingInHand } from './new-thing-in-hand.ts'
import type { ProjectStore } from './project-store.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import type { ViewRouter } from './view-router.ts'

export interface MapEditingHost {
  /** Has the `show-inspector` that every page shares. */
  readonly window: GObject.Object
  readonly store: Pick<ProjectStore, 'project' | 'idMark'>
  readonly scenes: Pick<SceneNavigator, 'currentSceneId'>
  readonly router: Pick<ViewRouter, 'currentView'>
  readonly toasts: Pick<WindowToasts, 'showToast'>
  readonly houses: Pick<HouseMoves, 'sayTapForCopy' | 'held'>
  engine(): Engine | null
  mapView(): SceneEditorView
  hand(): Pick<HandOnMap, 'thingChanged' | 'takeReadyMade'>
  /** A new thing that waits in the hand for its place. */
  newThing(): Pick<NewThingInHand, 'handChanged'>
  pictures(): Pick<MapPictures, 'drawOnGround'>
  /** Whether a session begins with the lines of the tiles. */
  isGridWanted(): boolean
  undo(): void
  redo(): void
}

type MapEditingActions = ReturnType<typeof installEditingActions> & ReturnType<typeof installInspectorActions>

/** What the actions of the map editor do to the open map and its page, and the layers of that map. */
export class MapEditing {
  private _recountId = 0

  constructor(private readonly _host: MapEditingHost) {}

  private get _engine(): Engine | null {
    return this._host.engine()
  }

  private get _view(): SceneEditorView {
    return this._host.mapView()
  }

  install(group: Gio.SimpleActionGroup): MapEditingActions {
    const history = installEditingActions(group, {
      setEngineTool: (next) => this._engine?.setActiveTool(next),
      setViewTool: (next) => this._view.setActiveTool(next),
      setEngineObjectBrush: (defId) => this._engine?.setObjectBrush(defId),
      setViewObjectBrush: (defId) => {
        this._host.newThing().handChanged(defId)
        this._host.hand().thingChanged(defId)
      },
      // The view owns the engine write here, unlike the object brush:
      // the terrain address needs the sprite set the sheet has open,
      // which only the view knows.
      setViewTerrain: (terrainId) => this._view.selectTerrainBrush(terrainId),
      setSelectedPlacements: (ids) => this._engine?.setSelectedPlacements([...ids]),
      editZones: (zoneId) => (zoneId ? this._view.editZones(zoneId) : this._view.openZones()),
      findTiles: () => {
        if (this._host.router.currentView === 'map') this._view.openFind()
      },
      takeReadyMade: (id) => this._host.hand().takeReadyMade(id),
      highlightPlacement: (id) => this._view.highlightPlacement(id),
      revealInspector: () => this._view.revealForSelection(),
      // The view decides where "Selected" lives — phone sheet or wide
      // inspector — so naming the page is enough; revealing the drawer
      // by hand here would fight the sheet on phone.
      editPlacement: () => this._view.showSheetPage('selected'),
      copyPlacement: () => void (this._view.copySelectedPlacement() && this._host.houses.sayTapForCopy()),
      movePlacement: () => this._view.armPlacementMove(),
      deletePlacement: () => {
        this._host.houses.held()
        this._view.deleteSelectedPlacement()
      },
      // Through the view's signal, as from the canvas menu and the Selected page's row: only it knows what is selected.
      doorTarget: () => this._view.requestDoorTargetForSelection(),
      drawRound: () => this._view.drawRoundForSelection(),
      drawOnGround: (cell, picture, isAlone) => {
        const mapId = this._engine?.currentMapId
        if (mapId) this._host.pictures().drawOnGround({ mapId, cell, picture, isAlone })
      },
      undo: () => this._host.undo(),
      redo: () => this._host.redo(),
      createLayer: (plane) => this._createLayer(plane),
    })

    const flags = installInspectorActions(group, {
      sidebarOwner: this._host.window,
      // Read once, here: the grid is a per-session toggle the user flips
      // constantly, so the preference seeds it and never tracks it. No
      // engine exists yet — `syncEngineState` pushes the action's state
      // into every engine it builds (`RESYNCED_WIN_ACTIONS`).
      showGridDefault: this._host.isGridWanted(),
      showSheetPage: (name) => this._view.showSheetPage(name),
      setEngineObjectsVisible: (visible) => this._engine?.setObjectsVisible(visible),
      setEngineShowGrid: (showGrid) => this._engine?.setShowGrid(showGrid),
      setEngineDimInactiveLayers: (dim) => this._engine?.setDimInactiveLayers(dim),
      setEngineShowWalls: (showWalls) => this._engine?.setShowWalls(showWalls),
    })
    return { ...history, ...flags }
  }

  /** Nothing is counted any more once the window goes. */
  stop(): void {
    if (this._recountId) GLib.source_remove(this._recountId)
    this._recountId = 0
  }

  /**
   * The Layers page counts what is on each layer. Not from inside a
   * frame, and once for a burst of history steps: it folds the whole map.
   */
  recountSoon(): void {
    if (this._recountId) return
    this._recountId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._recountId = 0
      const mapId = this._host.scenes.currentSceneId
      if (mapId) this._engine?.excalibur?.gameProjectResource?.getMapResource(mapId)?.syncShadowToMapData()
      this.refreshLayers()
      return GLib.SOURCE_REMOVE
    })
  }

  refreshLayers(): void {
    const sceneId = this._host.scenes.currentSceneId
    const mapData = sceneId ? this._host.store.project?.resource.maps.get(sceneId)?.mapData : undefined
    if (mapData) this._view.refreshLayers(mapData)
  }

  /** The layer to make for something that belongs at a height the map has no layer for. */
  layerFor({ mapId, plane }: { mapId: string; plane: LayerPlane }): LayerData | null {
    const layers = this._host.store.project?.resource.maps.get(mapId)?.mapData?.layers
    return layers ? this._layerDraft(layers, plane, () => _('Above')) : null
  }

  private _layerDraft(
    layers: readonly LayerData[],
    plane: LayerPlane | undefined,
    nameFor = (number: string) => _('Layer %s').replace('%s', () => number),
  ): LayerData {
    return nextLayerDraft(layers, plane, nameFor, this._engine?.usedLayerIds(), this._host.store.idMark())
  }

  /**
   * `win.new-layer(plane)` — append a fresh empty layer to the active
   * scene's map through the engine's undoable + collab-synced
   * `AddLayerCommand`. The command's `LAYER_LIST_CHANGED` re-reads the
   * Layers page; this only selects the new layer.
   *
   * A named plane comes from a section's own "Add a layer" row; the
   * empty string is Simple view's single row, which has no section to
   * name and so adds where the user is painting — the active layer's
   * plane.
   */
  private _createLayer(plane: string): void {
    const sceneId = this._host.scenes.currentSceneId
    if (!sceneId) return
    const layers = this._host.store.project?.resource.maps.get(sceneId)?.mapData?.layers
    if (!layers) return
    const activeId = this._view.activeLayerId
    const active = activeId ? layers.find((l) => l.id === activeId) : undefined
    const layer = this._layerDraft(layers, isLayerPlane(plane) ? plane : active?.plane)
    if (!this._engine?.addLayer(layer)) return
    this._view.selectLayer(layer.id)
    this._host.toasts.showToast(_('Added “%s”').replace('%s', () => layer.name))
  }
}
