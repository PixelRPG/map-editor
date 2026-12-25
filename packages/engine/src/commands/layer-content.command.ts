import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { forgetTaken, undoLayer } from '../services/friends-work.ts'
import { attachLayer, detachLayer, type LayerContent } from '../services/layer-content.service.ts'
import { showPaintOf } from './paint-tile.command.ts'
import type { Command } from './types.ts'

/**
 * Payload of {@link DuplicateLayerCommand} and
 * {@link RemoveLayerCommand} — the SAME shape for both, because the two
 * commands are each other's mirror: duplicate attaches on `apply` and
 * detaches on `revert`, remove the other way round.
 *
 * It carries the layer's whole CONTENT, not just its id:
 *
 * - `layer` includes its tile sprites in `LayerData.sprites`. At
 *   runtime those live in the plane tilemap's `MapEditorComponent`
 *   shadow, not on the layer, and that shadow is only synced back into
 *   `LayerData` on save — so the caller snapshots the live shadow into
 *   the payload at dispatch time.
 * - `placements` is every `ObjectPlacement` whose `layerId` is this
 *   layer; they are stored on `MapData`, not inside the layer, and
 *   would otherwise outlive it as orphans.
 *
 * Capturing both makes the command deterministic and transport-friendly
 * (AGENTS.md [Transport-ready primitives] rules 2 + 4): a peer applying
 * the op, and an undo three steps later, reconstruct exactly the layer
 * that was there — neither has to go looking for content that by then
 * may be gone.
 */
export interface LayerContentPayload extends LayerContent {
  /** Only in an undo of a duplicate: what was on it then (`layerLikeness`). With anything else on it, it stays. */
  ifLike?: string
}

/**
 * Duplicate a layer: a new layer (fresh id, "… copy" name) carrying a
 * copy of the original's tiles and placements. One command, one undo
 * step — the alternative, an add plus a paint per cell, would make
 * undoing a duplicate of a 1000-tile layer a thousand presses.
 *
 * Distinct from {@link AddLayerCommand}, which only splices an EMPTY
 * layer into `MapData.layers` and relies on the undo invariant that
 * later paints are reverted first. A duplicate arrives with content, so
 * it owns the shadow + placement writes itself.
 */
export class DuplicateLayerCommand implements Command<LayerContentPayload> {
  static readonly KIND = 'layer.duplicate'
  readonly kind = DuplicateLayerCommand.KIND

  constructor(readonly payload: LayerContentPayload) {}

  get label(): string {
    return `Duplicate layer "${this.payload.layer.name}"`
  }

  apply(scene: Scene): void {
    putLayer(scene, this.payload)
  }

  revert(scene: Scene): void {
    const { ifLike, layer } = this.payload
    if (ifLike === undefined) detachLayer(scene, this.payload)
    else if (scene instanceof MapScene) undoLayer(scene, layer.id, ifLike, this, false)
  }
}

/**
 * Delete a layer with everything on it. Invertible: `revert` puts the
 * layer back at its old index with its tiles and placements, which is
 * what makes the UI safe to skip a confirmation dialog for — the
 * "Deleted X · Undo" toast is the safeguard.
 */
export class RemoveLayerCommand implements Command<LayerContentPayload> {
  static readonly KIND = 'layer.remove'
  readonly kind = RemoveLayerCommand.KIND

  constructor(readonly payload: LayerContentPayload) {}

  get label(): string {
    return `Delete layer "${this.payload.layer.name}"`
  }

  apply(scene: Scene): void {
    detachLayer(scene, this.payload)
  }

  revert(scene: Scene): void {
    putLayer(scene, this.payload)
  }
}

function putLayer(scene: Scene, content: LayerContent): void {
  if (!attachLayer(scene, content) || !(scene instanceof MapScene)) return
  const { mapData } = scene.mapResource
  forgetTaken(mapData, { layerId: content.layer.id })
  for (const { id } of content.placements) forgetTaken(mapData, { thingId: id })
  showPaintOf(scene, content.layer.id)
}
