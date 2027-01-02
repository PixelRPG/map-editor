import type { EditorTool, LayerPlane, MapData } from '@pixelrpg/engine'
import {
  type BrushPage,
  type Engine,
  type LayerDescriptor,
  type LayersPage,
  planeOf,
  populatedPlanes,
  type SceneEditor,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { toLayerDescriptors } from '../../services/layer-descriptors.ts'
import { planeTarget } from '../../services/layer-draft.ts'
import { layerForThings, layerToOpen } from '../../services/map-places-store.ts'
import { uniqueIdFrom } from '../../services/project-store.ts'

/** What the layers ask the view they are in. */
export interface MapLayersHost {
  /** It has the badge. */
  editor(): SceneEditor
  engine(): Engine | null
  tool(): EditorTool
  /** What makes an id of this person's its own, see `uniqueIdFrom`. */
  idMark(): string
  /** Another layer is worked on, or it has another name: the sentence beside the badge is to be said again. */
  layerChanged(): void
  /** The map has no layer at this height yet, and somebody wants to work there. */
  addLayerTo(plane: LayerPlane): void
  /** A layer is gone, which was called `name`. */
  deleted(name: string): void
}

/**
 * The layers of the open map and which of them is worked on: what the list on
 * the page shows, and what a tap there asks of the map. The active layer is the
 * engine's to keep; whether the person chose it is known only here.
 */
export class MapLayers {
  private _layers: LayerDescriptor[] = []
  private _activeName = ''
  /** A choice of the person, and not only where the tool is of use. */
  private _isChosen = false
  /**
   * The layer a plane chip returns to. A person who moves Above → Below
   * → Above expects their roof layer back, not the plane's first one.
   */
  private readonly _lastByPlane = new Map<LayerPlane, string>()

  constructor(
    private readonly _page: LayersPage,
    private readonly _brushPage: BrushPage,
    private readonly _host: MapLayersHost,
  ) {}

  /** From the ground up, as the map has them. */
  get list(): readonly LayerDescriptor[] {
    return this._layers
  }

  /** The active layer id, read straight off `ActiveLayerComponent`. */
  get activeId(): string | null {
    return this._host.engine()?.excalibur?.getActiveLayer() ?? null
  }

  /** The active layer's name, for the sentence beside the badge. */
  get activeName(): string {
    return this._activeName
  }

  /** Another map was opened, which remembers `layerId` as the choice of the person. */
  open(mapData: MapData, layerId: string | null | undefined): void {
    this._layers = toLayerDescriptors(mapData)
    this._page.setLayers(this._layers)
    const open = layerToOpen(this._layers, layerId)
    // The layer it would open on anyway is no choice: older versions remembered it for every map.
    this._isChosen = open !== null && open === layerId && open !== layerToOpen(this._layers, null)
    if (open) this._setActive(open)
    this.followTool()
  }

  /** Make `layerId` the active layer — engine, top-bar chip and Layers page together. */
  select(layerId: string): void {
    this._isChosen = true
    this._setActive(layerId)
  }

  /** The active layer if it is the person's choice, to be found again when the map opens next time. */
  get chosenId(): string | null {
    return this._isChosen ? this.activeId : null
  }

  /** Until the person chooses a layer, each tool works where it is of use: things beside the hero, tiles below. */
  followTool(): void {
    if (this._isChosen) return
    const forThings = this._host.tool() === 'object' ? layerForThings(this._layers) : null
    const layerId = forThings ?? layerToOpen(this._layers, null)
    if (layerId && layerId !== this.activeId) this._setActive(layerId)
  }

  /**
   * Re-read the map's layer list into the Layers page + popover after a
   * `LAYER_LIST_CHANGED` (add / reorder / change of plane on ANY path —
   * local drop, undo, redo, a peer's op). Keeps the active layer; the
   * caller passes the live `mapData`, which is the single owner of the
   * order, so the tab never holds an order of its own.
   */
  refresh(mapData: MapData): void {
    this._layers = toLayerDescriptors(mapData)
    this._page.setLayers(this._layers)
    const activeId = this.activeId
    if (activeId) {
      this._page.selectLayer(activeId)
      const layer = this._layers.find((l) => l.id === activeId)
      if (layer) this._showActive(layer.id, layer)
    }
  }

  private _setActive(layerId: string): void {
    // No short-circuit on the current value — same reasoning as
    // `MapBrushes.setTile`: `ActiveLayerComponent` resets on every map load,
    // so the populate-from-project replay must always reach the engine.
    this._host.engine()?.setActiveLayer(layerId)
    const layer = this._layers.find((l) => l.id === layerId)
    this._showActive(layerId, layer)
    // Mirror selection back to the inspector layers tab.
    this._page.selectLayer(layerId)
  }

  /**
   * Push the active layer into every surface that shows it: the badge's
   * ring colour, the sentence beside it, the brush page's caption and
   * its plane chips. One writer, so the ring and the caption can never
   * disagree about which plane the next stroke lands on.
   */
  private _showActive(layerId: string, layer: LayerDescriptor | undefined): void {
    const plane = layer ? planeOf(layer) : 'ground'
    this._activeName = layer?.name ?? layerId
    this._host.editor().brushBadge.plane = plane
    this._brushPage.layerName = this._activeName
    this._brushPage.setActivePlane(plane, populatedPlanes(this._layers))
    this._lastByPlane.set(plane, layerId)
    this._host.layerChanged()
  }

  /**
   * Mirror an engine-side layer-flag change (the `LAYER_FLAG_CHANGED`
   * event — fired for local toggles, undo/redo AND inbound peer ops)
   * into the cached list + the Layers page's eye/padlock
   * row state. The tab write is re-emit-free, so a mirrored change
   * never dispatches a second command. This is the single owner of
   * the cache update — the toggle handlers themselves don't write it
   * (anti-parallel-state: one mutating path).
   */
  setFlag(layerId: string, flag: 'visible' | 'locked', value: boolean): void {
    const idx = this._layers.findIndex((l) => l.id === layerId)
    if (idx >= 0) this._layers[idx] = { ...this._layers[idx], [flag]: value }
    this._page.setLayerState(layerId, flag, value)
  }

  /**
   * A plane chip was tapped: activate that plane's last-used layer, or
   * its topmost one when this session has not been there yet. A plane
   * with no layer gets one (a single undo step) — a new game starts
   * with the ground only, and the author must still reach every height.
   */
  selectPlane(plane: LayerPlane): void {
    const target = planeTarget(this._layers, plane, this._lastByPlane.get(plane))
    if (target.kind === 'existing') this.select(target.id)
    else this._host.addLayerTo(plane)
  }

  /**
   * A row dropped in the Layers page: same plane → a reorder, another
   * plane → a change of plane (which carries the position too). Both
   * are registered commands, so undo and peers follow; the resulting
   * `LAYER_LIST_CHANGED` re-reads the list into the tab.
   */
  move(layerId: string, plane: LayerPlane, index: number): void {
    const layer = this._layers.find((l) => l.id === layerId)
    if (!layer) return
    if (planeOf(layer) === plane) this._host.engine()?.reorderLayer(layerId, index)
    else this._host.engine()?.setLayerPlane(layerId, plane, index)
  }

  /**
   * An inline rename committed in the Layers page. The page has already
   * dropped an empty or unchanged name, so anything arriving here is a
   * real `RenameLayerCommand`; `LAYER_LIST_CHANGED` puts the new name
   * back in the row and in the brush caption.
   */
  rename(layerId: string, name: string): void {
    this._host.engine()?.renameLayer(layerId, name)
  }

  /**
   * Copy a layer with its tiles and placements. The copy needs an id
   * and a name nobody holds yet, and the engine deliberately does not
   * mint ids — that vocabulary is the maker's — so they are chosen here.
   */
  duplicate(layerId: string): void {
    const layer = this._layers.find((l) => l.id === layerId)
    if (!layer) return
    const name = _('%s copy').replace('%s', () => layer.name)
    const engine = this._host.engine()
    if (!engine) return
    const id = uniqueIdFrom(name, engine.usedLayerIds(), 'layer', this._host.idMark())
    engine.duplicateLayer(layerId, { id, name })
  }

  /**
   * Delete a layer without asking: REDESIGN § 6.3 answers with a toast
   * carrying Undo rather than a dialog, and the command is invertible,
   * so the host gets the name the row HAD — by the time the toast is up
   * the layer is out of the cache.
   *
   * Deleting the active layer would otherwise leave the engine pointing
   * at a layer that no longer exists, so the topmost survivor takes
   * over; the engine refuses to remove the last one, so there is always
   * one left.
   */
  remove(layerId: string): void {
    const layer = this._layers.find((l) => l.id === layerId)
    if (!layer) return
    const wasActive = this.activeId === layerId
    if (!this._host.engine()?.removeLayer(layerId)) return
    if (wasActive) {
      const next = this._layers[this._layers.length - 1]
      if (next) this._setActive(next.id)
    }
    this._host.deleted(layer.name)
  }
}
