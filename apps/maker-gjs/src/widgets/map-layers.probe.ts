/** The widget half of `map-layers.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { LayerData, LayerPlane, MapData } from '@pixelrpg/engine'
import type { BrushPage, Engine, LayersPage } from '@pixelrpg/gjs'

import type { LoadedProject } from '../services/project-loader.ts'
// The barrel: it registers every type the view's template names.
import { SceneEditorView } from './index.ts'

interface Parts {
  _pages: { layers: LayersPage; brush: BrushPage }
  _editor: { brushLabel: string; brushBadge: { plane: LayerPlane } }
}

const layer = (id: string, name: string, plane: LayerPlane, more: Partial<LayerData> = {}): LayerData =>
  ({ id, name, plane, visible: true, sprites: [], ...more }) as LayerData

/** From the ground up; two of them above the hero. */
const TOWN: readonly LayerData[] = [
  layer('floor', 'Floor', 'ground'),
  layer('people', 'People', 'hero'),
  layer('roof', 'Roof', 'overlay'),
  layer('clouds', 'Clouds', 'overlay'),
]

/** The map view with `layers`, over an engine that does to them what it is told and says so as the real one does. */
export async function openLayers(layers: readonly LayerData[] = TOWN, remembered: string | null = null) {
  Adw.init()
  const view = new SceneEditorView()
  const { _pages: pages, _editor: editor } = view as unknown as Parts
  const map = { id: 'town', layers: [...layers], objectPlacements: [], columns: 1, rows: 1 } as unknown as MapData
  const asked: unknown[][] = []
  let active: string | null = null
  let canRemove = true

  const actions = new Gio.SimpleActionGroup()
  const newLayer = new Gio.SimpleAction({ name: 'new-layer', parameterType: new GLib.VariantType('s') })
  newLayer.connect('activate', (_a, plane) => void asked.push(['new', plane?.unpack()]))
  actions.add_action(newLayer)
  view.insert_action_group('win', actions)

  const planes: { shown: LayerPlane | null; filled: readonly LayerPlane[] } = { shown: null, filled: [] }
  const setActivePlane = pages.brush.setActivePlane.bind(pages.brush)
  pages.brush.setActivePlane = (plane, filled) => {
    Object.assign(planes, { shown: plane, filled })
    setActivePlane(plane, filled)
  }

  /** What the list shows: a hidden page marks no row itself, so it counts what it is told. */
  const list: { layers: readonly string[]; marked: string | null } = { layers: [], marked: null }
  const setLayers = pages.layers.setLayers.bind(pages.layers)
  pages.layers.setLayers = (all) => {
    Object.assign(list, { layers: all.map(({ name }) => name), marked: null })
    setLayers(all)
  }
  const selectLayer = pages.layers.selectLayer.bind(pages.layers)
  pages.layers.selectLayer = (id) => {
    list.marked = id
    selectLayer(id)
  }

  /** Answers nothing to whatever else it is asked. */
  const only = (known: object) =>
    new Proxy(known, { get: (all, name) => Reflect.get(all, name) ?? (() => null) }) as unknown
  const note =
    (name: string) =>
    (...told: unknown[]) =>
      void asked.push([name, ...told])
  const engine = {
    excalibur: only({ getActiveLayer: () => active, getSelectedPlacements: () => [], previewWalk: () => {} }),
    setActiveLayer: (id: string) => {
      active = id
    },
    reorderLayer: note('reorder'),
    setLayerPlane: note('plane'),
    setLayerVisible: note('visible'),
    setLayerLocked: note('locked'),
    renameLayer: note('rename'),
    duplicateLayer: note('copy'),
    usedLayerIds: () => new Set(map.layers.map(({ id }) => id)),
    removeLayer: (id: string) => {
      asked.push(['remove', id])
      if (!canRemove) return false
      map.layers = map.layers.filter((one) => one.id !== id)
      view.refreshLayers(map)
      return true
    },
    showTilesOf: () => 'roof',
  }
  Object.assign(view, { _engine: only(engine) as Engine })
  view.idMark = () => 'mia'
  const deleted: string[] = []
  view.connect('layer-deleted', (_v, name) => void deleted.push(name))

  const resource = { getMap: async () => map }
  const open = async (layerId: string | null) => {
    // The layer comes first; the sheets and things of a real project are of no interest here.
    await view.populateFromProject({ resource } as unknown as LoadedProject, 'town', layerId).catch(() => {})
  }
  await open(remembered)

  return {
    view,
    page: pages.layers,
    asked,
    deleted,
    planes,
    list,
    open,
    active: () => active,
    /** Another map was opened in the meantime: the engine has no layer yet. */
    forget: () => {
      active = null
    },
    keepAll: () => {
      canRemove = false
    },
    label: () => editor.brushLabel,
    ring: () => editor.brushBadge.plane,
    caption: () => pages.brush.layerName,
    tapPlane: (plane: LayerPlane) => pages.brush.emit('plane-selected', plane),
    /** What the map has now, as after a step of anybody. */
    change: (change: (layers: LayerData[]) => LayerData[]) => {
      map.layers = change(map.layers)
      view.refreshLayers(map)
    },
  }
}
