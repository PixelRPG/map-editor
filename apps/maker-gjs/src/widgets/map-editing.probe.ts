/** The widget half of `map-editing.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Gio from '@girs/gio-2.0'
import type { LayerData, LayerPlane, MapData } from '@pixelrpg/engine'

import { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { newGame, openLibrary, wordsOf } from './library-verbs.probe.ts'

/** The window's parts around the open map. */
interface Parts {
  _engineCtl: { _events: { emit(event: string, told: unknown): void } }
  _doors: { arrivals: object }
  _houses: object
  newThings: { inHand: object }
  _session: { connectedCollab(): unknown }
}

/** What the engine and the page of the map answer. */
const answers = {
  /** The tap of a question on the map that undo takes back first. */
  hasTap: false,
  /** Whether something was selected to copy. */
  copies: true,
  /** What undo and redo found; `null` at the end of the stack. */
  step: null as { command: object; changed: boolean } | null,
  takesLayers: true,
  usedIds: new Set<string>(),
  activeLayer: null as string | null,
}

/** A window with a map open whose engine and page only note what is asked of them. */
export async function openMap({ game = newGame() as string | null, showGrid = false, hasEngine = true } = {}) {
  const { prototype } = EditorDefaultsService
  const own = Object.getOwnPropertyDescriptor(prototype, 'showGrid') as PropertyDescriptor
  Object.defineProperty(prototype, 'showGrid', { ...own, get: () => showGrid })
  const at = await openLibrary({ game }).finally(() => Object.defineProperty(prototype, 'showGrid', own))
  const parts = at.parts as unknown as Parts
  const { asked, note, project } = at
  const map = [...(project?.resource.maps.values() ?? [])][0]?.mapData as MapData | undefined
  at.scene.id = map?.id ?? null
  const says = { ...answers }

  const excalibur = {
    finishStroke: () => {},
    nextStep: () => null,
    getPendingWay: () => null,
    canUndo: () => true,
    canRedo: () => true,
    gameProjectResource: {
      getMapResource: (id: string) => ({ syncShadowToMapData: () => void asked.push(['engine.sync', id]) }),
    },
  }
  const engine = {
    excalibur,
    getCameraView: () => null,
    currentMapId: map?.id ?? null,
    usedLayerIds: () => says.usedIds,
  }
  note('engine', engine, {
    setActiveTool: undefined,
    setObjectBrush: undefined,
    setSelectedPlacements: undefined,
    setObjectsVisible: undefined,
    setShowGrid: undefined,
    setDimInactiveLayers: undefined,
    setShowWalls: undefined,
    undo: () => says.step,
    redo: () => says.step,
    addLayer: () => says.takesLayers,
  })
  Object.defineProperty(parts._engineCtl, 'engine', { configurable: true, get: () => (hasEngine ? engine : null) })

  const view = at.parts._scene_editor_view
  note('map', view, {
    setActiveTool: undefined,
    selectTerrainBrush: undefined,
    editZones: undefined,
    openZones: undefined,
    openFind: undefined,
    highlightPlacement: undefined,
    revealForSelection: undefined,
    showSheetPage: undefined,
    copySelectedPlacement: () => says.copies,
    armPlacementMove: undefined,
    deleteSelectedPlacement: undefined,
    requestDoorTargetForSelection: undefined,
    drawRoundForSelection: undefined,
    selectLayer: undefined,
    showHistoryStep: undefined,
  })
  ;(view as { refreshLayers(map: MapData): void }).refreshLayers = ({ id }) =>
    void asked.push(['map.refreshLayers', id])
  Object.defineProperty(view, 'activeLayerId', { get: () => says.activeLayer })
  note('hand', at.parts._hand, { thingChanged: undefined, takeReadyMade: undefined })
  note('inHand', parts.newThings.inHand, { handChanged: undefined })
  note('houses', parts._houses, { sayTapForCopy: undefined, held: undefined })
  note('pictures', at.parts._mapPictures, { drawOnGround: undefined })
  note('arrivals', parts._doors.arrivals, { undoTap: () => says.hasTap })
  note('store', at.parts._projectStore, { idMark: 'mine' })

  const group = at.window as unknown as { _winActions: Gio.SimpleActionGroup }
  const during = (go: () => void) => at.there(go).asked
  const emit = (event: string, told: unknown = {}) => parts._engineCtl._events.emit(event, told)
  return {
    ...at,
    says,
    map,
    during,
    emit,
    /** Runs an action of the window; answers what was asked of whom. */
    run: (name: string, target?: unknown) => during(() => at.window.activateAction('win', name, target)),
    state: (name: string) => group._winActions.get_action_state(name)?.deepUnpack(),
    hasPanel: () => (at.window as unknown as { show_inspector: boolean }).show_inspector,
    isEnabled: (name: string) => group._winActions.get_action_enabled(name),
    action: (name: string) => group._winActions.lookup_action(name) as Gio.SimpleAction,
    /** What an engine is given that wants a layer at a height. */
    wantLayer: (mapId: string, plane: LayerPlane) => {
      const given: LayerData[] = []
      emit('layer-wanted', { mapId, plane, use: (layer: LayerData) => void given.push(layer) })
      return given
    },
    /** What the newest toast says. */
    words: () => wordsOf(at.toasts().at(-1)),
  }
}
