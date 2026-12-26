/** An undo or redo looks first whether a friend has worked on what it would change. */

import type { Command } from '../commands/index.ts'
import { DuplicateLayerCommand } from '../commands/layer-content.command.ts'
import { AddLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { placeBeside, ReorderLayerCommand, SetLayerPlaneCommand } from '../commands/layer-order.command.ts'
import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import {
  contentOf,
  type FriendsWork,
  hasFriendMoved,
  hasFriendWorkedOn,
  isFriendsThing,
  isStillAt,
  layerLikeness,
  likeness,
  neighboursOf,
  workOnNew,
} from '../services/friends-work.ts'
import { layerById, placementById } from '../services/map-lookup.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'

/** The step as it is to be done now, or why it is not. */
export type CarefulStep = { readonly command: Command } | { readonly kept: FriendsWork }

/**
 * `isWatched`: a friend is here whose app does the same, so the step says what
 * it saw. Should an edit of the friend cross it, both sides then leave alone
 * what the friend worked on.
 */
export function carefulStep(
  scene: MapScene,
  command: Command,
  direction: 'redo' | 'revert',
  isWatched: boolean,
): CarefulStep {
  if (!scene.mapResource?.mapData) return { command }
  if (command instanceof ReorderLayerCommand || command instanceof SetLayerPlaneCommand) {
    return carefulMove(scene, command, direction, isWatched)
  }
  const map = scene.mapResource.mapData
  if (command instanceof PlaceObjectCommand && !command.payload.replaced) {
    const { placement } = command.payload
    const now = placementById(map, placement.id)
    // An older app would put it there as it was at first.
    if (direction === 'redo') return now ? { kept: 'thing-changed' } : { command }
    if (isFriendsThing(map, placement)) return { kept: 'thing-changed' }
    return { command: isWatched && now ? new PlaceObjectCommand({ placement, ifLike: likeness(now) }) : command }
  }
  if (direction === 'redo') return { command }
  const isNew = command instanceof AddLayerCommand
  if (!isNew && !(command instanceof DuplicateLayerCommand)) return { command }
  const { payload } = command
  const content = contentOf(scene, payload.layer.id)
  if (!content) return { command }
  const ifLike = layerLikeness(content)
  const came = isNew ? { layer: { ...payload.layer, sprites: [] }, index: 0, placements: [] } : command.payload
  if (hasFriendWorkedOn(map, payload.layer.id) && ifLike !== layerLikeness(came)) {
    return { kept: isNew ? workOnNew(content) : 'layer-changed' }
  }
  if (!isWatched) return { command }
  return {
    command: isNew
      ? new AddLayerCommand({ ...command.payload, ifLike })
      : new DuplicateLayerCommand({ ...command.payload, ifLike }),
  }
}

function carefulMove(
  scene: MapScene,
  command: ReorderLayerCommand | SetLayerPlaneCommand,
  direction: 'redo' | 'revert',
  isWatched: boolean,
): CarefulStep {
  const map = scene.mapResource.mapData
  const { from, to, layerId, index, previousIndex } = command.payload
  const [left, goal] = direction === 'revert' ? [to, from] : [from, to]
  const layer = layerById(map, layerId)
  if (!left || !goal || !layer) return { command }
  if (hasFriendMoved(map, layerId) && !isStillAt(map.layers, layerId, left, DEFAULT_LAYER_PLANE)) {
    return { kept: 'layer-moved' }
  }
  // An app that knows only the numbers gets the right one.
  const at = placeBeside(map.layers, layerId, goal, direction === 'revert' ? previousIndex : index)
  const place = direction === 'revert' ? { previousIndex: at } : { index: at }
  const ifAt = isWatched ? { ifAt: { ...neighboursOf(map.layers, layerId), plane: layer.plane } } : {}
  return {
    command:
      command instanceof ReorderLayerCommand
        ? new ReorderLayerCommand({ ...command.payload, ...place, ...ifAt })
        : new SetLayerPlaneCommand({ ...command.payload, ...place, ...ifAt }),
  }
}
