import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import {
  bringLayerBack,
  bringThingBack,
  forgetTaken,
  noteDeleted,
  tellKept,
  undoThing,
} from '../services/friends-work.ts'
import { placementById } from '../services/map-lookup.ts'
import { attachPlacement, detachPlacement } from '../services/placement-store.service.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import { editedThing, thingTakenBack } from '../utils/placement-edit.ts'
import { showPaintOf } from './paint-tile.command.ts'
import type { Command, CommandFootprint } from './types.ts'

/** Payload of {@link PlaceObjectCommand} / {@link RemoveObjectCommand}. */
export interface ObjectPlacementPayload {
  /** The full placement (stable id) — carried whole so revert can restore it. */
  placement: ObjectPlacement
  /**
   * The placement this one REPLACED (same id), captured by
   * {@link PlaceObjectCommand.apply} when it overwrites an existing
   * entry — so revert restores the previous placement instead of
   * deleting it. Absent for a plain place onto an empty id. Stamped
   * before `COMMAND_EXECUTED` fires, so the wire payload carries it
   * and a remote revert converges to the same restored state.
   */
  replaced?: ObjectPlacement
  /** Only in the undo of a new thing: what it was like then (`likeness`). When it is another one now, it stays. */
  ifLike?: string
}

/**
 * Place an object on the map: append the placement to
 * `mapData.objectPlacements` and spawn its entity live. Invertible —
 * `revert` removes it, or — when the place REPLACED an existing
 * same-id placement (the update path) — takes the change back.
 *
 * A replace changes only what differs between `replaced` and `placement`:
 * two people may work on one thing at once, one moving it while the other
 * translates its words, and neither edit nor its undo may take the other's
 * along. Where both changed the same, the later edit counts, and an undo or
 * redo leaves it alone. Somebody who deleted the thing meanwhile has the last word. Like every {@link Command} the payload is pure,
 * JSON-serialisable data (stable ids only) so it doubles as the undo
 * entry AND the wire message for peers.
 */
export class PlaceObjectCommand implements Command<ObjectPlacementPayload> {
  static readonly KIND = 'object.place'
  readonly kind = PlaceObjectCommand.KIND

  constructor(readonly payload: ObjectPlacementPayload) {}

  get label(): string {
    return `Place object (${this.payload.placement.tileX}, ${this.payload.placement.tileY})`
  }

  apply(scene: Scene): void {
    if (!(scene instanceof MapScene)) return
    // Same-id replace (the "update a placement" path): capture what we
    // overwrite. Re-applies (redo / replayed duplicate delivery) keep the
    // FIRST capture — overwriting it with our own placement would make a
    // later revert a no-op.
    const { placement } = this.payload
    if (this.payload.replaced) for (const id of bringThingBack(scene, placement.id)) showPaintOf(scene, id)
    const existing = placementOn(scene, placement.id)
    if (existing && this.payload.replaced === undefined && !sameJsonValue(existing, placement)) {
      this.payload.replaced = existing
    }
    const { replaced } = this.payload
    if (!replaced) put(scene, placement)
    else if (existing) put(scene, editedThing(existing, replaced, placement))
  }

  /** What a friend changed since stays, and a new thing that is still there stayed because of that. */
  reapply(scene: Scene): void {
    if (!(scene instanceof MapScene)) return
    const { placement, replaced } = this.payload
    if (replaced && placementOn(scene, placement.id)) this.takeBack(scene, replaced, placement)
    else if (replaced || !placementOn(scene, placement.id)) this.apply(scene)
  }

  revert(scene: Scene): void {
    if (!(scene instanceof MapScene)) return
    const { placement, replaced, ifLike } = this.payload
    const detach = () => detachPlacement(scene, placement.id)
    if (!replaced) {
      if (ifLike === undefined) detach()
      else undoThing(scene, placement, ifLike, this, detach)
      return
    }
    this.takeBack(scene, placement, replaced)
  }

  /** Only what is still as in `from` becomes as in `to`. */
  private takeBack(scene: MapScene, from: ObjectPlacement, to: ObjectPlacement): void {
    for (const id of bringThingBack(scene, from.id)) showPaintOf(scene, id)
    const existing = placementOn(scene, from.id)
    if (!existing) return
    const next = thingTakenBack(existing, from, to, () => tellKept(scene.mapResource.mapData, this, 'thing-changed'))
    put(scene, next)
  }

  footprint(): CommandFootprint {
    return placementFootprint(this.payload.placement)
  }
}

/** The one cell a placement occupies — the object's own tile. */
function placementFootprint(placement: ObjectPlacement): CommandFootprint {
  return { layerId: placement.layerId, tiles: [{ tileX: placement.tileX, tileY: placement.tileY }] }
}

/** Put a thing on the map, and with it the layer it is on, should an undo have taken that away. */
function put(scene: MapScene, placement: ObjectPlacement): void {
  if (bringLayerBack(scene, placement.layerId, 'layer-filled')) showPaintOf(scene, placement.layerId)
  // Somebody deleted the layer in the same moment: a map with a thing on no layer could not be read again.
  if (!scene.mapResource.mapData.layers.some(({ id }) => id === placement.layerId)) return
  attachPlacement(scene, placement)
  forgetTaken(scene.mapResource.mapData, { thingId: placement.id })
}

function placementOn(scene: MapScene, id: string): ObjectPlacement | undefined {
  return placementById(scene.mapResource.mapData, id)
}

/**
 * Remove an object from the map: drop the placement + despawn its entity.
 * Invertible — `revert` re-adds + re-spawns the captured placement.
 */
export class RemoveObjectCommand implements Command<ObjectPlacementPayload> {
  static readonly KIND = 'object.remove'
  readonly kind = RemoveObjectCommand.KIND

  constructor(readonly payload: ObjectPlacementPayload) {}

  get label(): string {
    return `Remove object "${this.payload.placement.id}"`
  }

  apply(scene: Scene): void {
    if (!(scene instanceof MapScene)) return
    const { id } = this.payload.placement
    detachPlacement(scene, id)
    noteDeleted(scene.mapResource.mapData, id)
  }

  revert(scene: Scene): void {
    if (scene instanceof MapScene) put(scene, this.payload.placement)
  }

  footprint(): CommandFootprint {
    return placementFootprint(this.payload.placement)
  }
}
