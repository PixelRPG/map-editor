import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { forgetTaken, undoLayer } from '../services/friends-work.ts'
import { detachLayer } from '../services/layer-content.service.ts'
import type { LayerData } from '../types/data/index.ts'
import { showPaintOf } from './paint-tile.command.ts'
import type { Command } from './types.ts'

/**
 * Payload of {@link AddLayerCommand}. The caller builds the full
 * {@link LayerData} (stable id + name); `index` is the insertion point
 * in `MapData.layers` (appended when omitted / out of range).
 */
export interface AddLayerPayload {
  layer: LayerData
  index?: number
  /** Only in an undo: what was on the layer then (`layerLikeness`). With anything else on it, it stays. */
  ifLike?: string
}

/**
 * Add a layer to the active map's `MapData.layers`. Layers are PERSISTED
 * document state (saved into the shared map JSON), so per AGENTS.md
 * [Transport-ready primitives] rule 2 the mutation rides a registered
 * Command — a peer applying the op gets the same layer, and undo removes
 * it. `revert` removes the layer by id, with all that is on it. One's own
 * strokes on it are undone before; what is on it then is a friend's, and the
 * layer stays for it when the undo says what it saw (`services/friends-work.ts`).
 *
 * Idempotent on `apply`: a layer whose id already exists is skipped
 * (mirrors the flag commands' tolerant `resolveLayer`), so a replayed
 * op / double-dispatch can't duplicate it.
 */
export class AddLayerCommand implements Command<AddLayerPayload> {
  static readonly KIND = 'layer.add'
  readonly kind = AddLayerCommand.KIND

  constructor(readonly payload: AddLayerPayload) {}

  get label(): string {
    return `Add layer "${this.payload.layer.name}"`
  }

  apply(scene: Scene): void {
    // Done again, it may have been painted on.
    if (!this.add(scene) || !(scene instanceof MapScene)) return
    forgetTaken(scene.mapResource.mapData, { layerId: this.payload.layer.id })
    showPaintOf(scene, this.payload.layer.id)
  }

  /** `false` when the layer is there already. */
  private add(scene: Scene): boolean {
    const layers = layersOf(scene)
    if (!layers) return false
    if (layers.some((l) => l.id === this.payload.layer.id)) return false
    const { index } = this.payload
    // A copy: the map's own layer is renamed and saved into later, and this
    // payload is the undo step that has to stay what it was.
    const layer = { ...this.payload.layer }
    if (index === undefined || index < 0 || index > layers.length) {
      layers.push(layer)
    } else {
      layers.splice(index, 0, layer)
    }
    return true
  }

  revert(scene: Scene): void {
    const { ifLike, layer } = this.payload
    // Whoever had the layer no more, or has an older app, does not say what was on it: a friend's thing may be.
    if (ifLike === undefined) detachLayer(scene, this.payload)
    else if (scene instanceof MapScene) undoLayer(scene, layer.id, ifLike, this, true)
  }
}

/**
 * Payload of {@link RenameLayerCommand}. `previousName` is captured by
 * the caller at dispatch time so `revert` needs no lookup and a remote
 * peer converges to the same name even if it renamed concurrently.
 */
export interface RenameLayerPayload {
  layerId: string
  name: string
  previousName: string
}

/**
 * Rename a layer. The name is persisted document state (it ends up in
 * the shared map JSON and in every peer's Layers page), so per
 * AGENTS.md [Transport-ready primitives] rule 2 it rides a registered
 * Command rather than a direct field write — the inline entry on the
 * row commits through the op-log, which makes the rename undoable and
 * visible to peers.
 */
export class RenameLayerCommand implements Command<RenameLayerPayload> {
  static readonly KIND = 'layer.rename'
  readonly kind = RenameLayerCommand.KIND

  constructor(readonly payload: RenameLayerPayload) {}

  get label(): string {
    return `Rename layer to "${this.payload.name}"`
  }

  apply(scene: Scene): void {
    this.write(scene, this.payload.name)
  }

  revert(scene: Scene): void {
    this.write(scene, this.payload.previousName, this.payload.name)
  }

  reapply(scene: Scene): void {
    this.write(scene, this.payload.name, this.payload.previousName)
  }

  /** Gives the layer back the name it has at this moment. */
  nameNow(scene: Scene): RenameLayerCommand | null {
    const { layerId, name } = this.payload
    const now = layersOf(scene)?.find((l) => l.id === layerId)?.name
    return now === undefined ? null : new RenameLayerCommand({ layerId, name: now, previousName: name })
  }

  /** With `instead` only a layer that is still called that gets the name: a name a friend gave it since stays. */
  private write(scene: Scene, name: string, instead?: string): void {
    const layer = layersOf(scene)?.find((l) => l.id === this.payload.layerId)
    if (!layer) {
      console.warn(`[RenameLayer] no layer resolves for id "${this.payload.layerId}" — command skipped`)
      return
    }
    if (instead === undefined || layer.name === instead) layer.name = name
  }
}

/** Resolve the active map's mutable `layers` array, or `null` off a realised `MapScene`. */
function layersOf(scene: Scene): LayerData[] | null {
  if (!(scene instanceof MapScene)) return null
  return scene.mapResource?.mapData?.layers ?? null
}
