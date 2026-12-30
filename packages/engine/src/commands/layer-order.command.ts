import { type Scene, TileMap } from 'excalibur'
import { TileMapPlaneComponent } from '../components/index.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { tellKept } from '../services/friends-work.ts'
import { indexBeside, isStillAt, type LayerSpot } from '../services/layer-place.ts'
import { movePlaneOfLayer } from '../services/layer-plane.service.ts'
import { refreshAllTileGraphics } from '../services/tile-graphics.manager.ts'
import type { LayerData, LayerPlane } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import type { Command } from './types.ts'

/**
 * Payload of {@link ReorderLayerCommand}. `index` is the layer's
 * position in `MapData.layers` after the move, `previousIndex` the one
 * before it — both captured by the caller at dispatch time so `revert`
 * needs no lookup. Stable `LayerData.id`, never an array slot alone.
 */
export interface ReorderLayerPayload extends LayerMove {
  layerId: string
  index: number
  previousIndex: number
}

/**
 * Where a layer is taken from and to, by its neighbours: a number in the list
 * means something else once a friend added, moved or removed a layer. Older
 * apps do not know these and go by the numbers.
 */
export interface LayerMove {
  from?: LayerSpot
  to?: LayerSpot
  /** Only in an undo or redo: where the layer was then. When it is elsewhere now, a friend moved it and it stays. */
  ifAt?: LayerSpot
}

/**
 * Payload of {@link SetLayerPlaneCommand}. `previousPlane` is the raw
 * field (possibly absent — a legacy layer that relied on the ground
 * default) so `revert` puts the file back exactly, key-less if it was.
 * A change of plane also carries a list position, because a drag from
 * one section of the Layers page into another lands at a row, and that
 * row is an array index: one command, one undo step.
 */
export interface SetLayerPlanePayload extends LayerMove {
  layerId: string
  plane: LayerPlane
  previousPlane: LayerPlane | undefined
  index: number
  previousIndex: number
}

/**
 * Move a layer inside `MapData.layers`. The array position is the one
 * ordering rule inside a plane (`services/layer-order.ts`) — it decides
 * which of two layers' sprites shows on top of a shared cell and which
 * one `WalkOnTileSystem` asks first — so a reorder is document state
 * and rides the op-log (peers + undo), per AGENTS.md § Transport-ready
 * primitives rule 2.
 *
 * `apply` rebuilds the graphics of the layer's plane tilemap, because
 * every cell that stacks this layer with a sibling may now draw in a
 * different order. Idempotent: applying twice leaves the layer at
 * `index`.
 */
export class ReorderLayerCommand implements Command<ReorderLayerPayload> {
  static readonly KIND = 'layer.reorder'
  readonly kind = ReorderLayerCommand.KIND

  constructor(readonly payload: ReorderLayerPayload) {}

  get label(): string {
    return `Move layer "${this.payload.layerId}"`
  }

  apply(scene: Scene): void {
    this.moveTo(scene, this.payload.index)
  }

  revert(scene: Scene): void {
    const index = stepIndex(scene, this, 'revert')
    if (index !== null) this.moveTo(scene, index)
  }

  reapply(scene: Scene): void {
    const index = stepIndex(scene, this, 'redo')
    if (index !== null) this.moveTo(scene, index)
  }

  private moveTo(scene: Scene, index: number): void {
    const layers = layersOf(scene)
    if (!layers) return
    const layer = moveLayer(layers, this.payload.layerId, index)
    if (!layer || !(scene instanceof MapScene)) return
    const tileMap = tileMapForPlane(scene, layer.plane ?? DEFAULT_LAYER_PLANE)
    if (tileMap) refreshAllTileGraphics(tileMap, scene.mapResource)
    scene.mapResource.refreshBridges()
  }
}

/**
 * Move a layer to another plane — the cross-layer half of the depth
 * model, "Below / At / Above the hero". Document state like the flags,
 * so it rides the op-log.
 *
 * Besides the field write, `apply` moves the layer's live tile sprites
 * from the old plane's tilemap shadow to the new one (they are keyed by
 * plane at runtime), re-pins the z of the placement actors that
 * reference the layer, and rebuilds both tilemaps' graphics — the
 * canvas shows the move immediately, on the peer that applied the op
 * as well as the one that dragged. `revert` restores the previous plane
 * field exactly (absent stays absent) and moves everything back.
 */
export class SetLayerPlaneCommand implements Command<SetLayerPlanePayload> {
  static readonly KIND = 'layer.set-plane'
  readonly kind = SetLayerPlaneCommand.KIND

  constructor(readonly payload: SetLayerPlanePayload) {}

  get label(): string {
    return `Move layer "${this.payload.layerId}" to the ${this.payload.plane} plane`
  }

  apply(scene: Scene): void {
    this.transition(scene, this.payload.plane, this.payload.index)
  }

  revert(scene: Scene): void {
    const index = stepIndex(scene, this, 'revert')
    if (index !== null) this.transition(scene, this.payload.previousPlane, index)
  }

  reapply(scene: Scene): void {
    const index = stepIndex(scene, this, 'redo')
    if (index !== null) this.transition(scene, this.payload.plane, index)
  }

  private transition(scene: Scene, plane: LayerPlane | undefined, index: number): void {
    const layers = layersOf(scene)
    if (!layers) return
    const layer = moveLayer(layers, this.payload.layerId, index)
    if (!layer) return
    const from = layer.plane ?? DEFAULT_LAYER_PLANE
    const to = plane ?? DEFAULT_LAYER_PLANE
    if (plane === undefined) delete layer.plane
    else layer.plane = plane
    if (!(scene instanceof MapScene)) return
    if (from !== to) movePlaneOfLayer(scene, layer.id, from, to)
    // The destination plane's cell order changed even when the plane
    // did not (a same-plane drop still moved the row); the source's
    // changed when sprites left it.
    for (const p of from === to ? [to] : [from, to]) {
      const tileMap = tileMapForPlane(scene, p)
      if (tileMap) refreshAllTileGraphics(tileMap, scene.mapResource)
    }
    scene.mapResource.refreshBridges()
  }
}

/** Where an undo or redo of a move puts the layer; `null` = a friend moved it, so it stays. */
function stepIndex(
  scene: Scene,
  command: ReorderLayerCommand | SetLayerPlaneCommand,
  direction: 'redo' | 'revert',
): number | null {
  const { layerId, ifAt, from, to, index, previousIndex } = command.payload
  const [spot, plain] = direction === 'revert' ? [from, previousIndex] : [to, index]
  const layers = layersOf(scene)
  if (!layers || !ifAt || !spot || !(scene instanceof MapScene)) return plain
  if (!layers.some(({ id }) => id === layerId)) return null
  if (!isStillAt(layers, layerId, ifAt, DEFAULT_LAYER_PLANE)) {
    tellKept(scene.mapResource.mapData, command, 'layer-moved')
    return null
  }
  return placeBeside(layers, layerId, spot, plain)
}

/** The index the layer gets beside its old neighbours. */
export function placeBeside(layers: readonly LayerData[], layerId: string, spot: LayerSpot, index: number): number {
  return indexBeside(
    layers.filter(({ id }) => id !== layerId),
    spot,
    index,
  )
}

/** Resolve the active map's mutable `layers` array, or `null` off a realised `MapScene`. */
function layersOf(scene: Scene): LayerData[] | null {
  if (!(scene instanceof MapScene)) return null
  return scene.mapResource?.mapData?.layers ?? null
}

/**
 * Splice `layerId` to `index` (clamped) in place; returns the layer, or
 * `null` for an unknown id — a peer can move a layer this map no longer
 * has, which is non-critical and warned rather than thrown.
 */
function moveLayer(layers: LayerData[], layerId: string, index: number): LayerData | null {
  const current = layers.findIndex((layer) => layer.id === layerId)
  if (current < 0) {
    console.warn(`[LayerOrder] no layer resolves for id "${layerId}" — command skipped`)
    return null
  }
  const [layer] = layers.splice(current, 1)
  const target = Math.max(0, Math.min(index, layers.length))
  layers.splice(target, 0, layer)
  return layer
}

/** The scene's tilemap for `plane`, or `null` before the map is realised. */
function tileMapForPlane(scene: MapScene, plane: LayerPlane): TileMap | null {
  for (const entity of scene.world.entityManager.entities) {
    if (entity instanceof TileMap && entity.get(TileMapPlaneComponent)?.plane === plane) return entity
  }
  return null
}
