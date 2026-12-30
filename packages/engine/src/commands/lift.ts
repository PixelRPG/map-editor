/**
 * A command whose result asks what is there must be lifted off before a
 * friend's edit goes in under it (`applyUnder`), and is done anew on top. That
 * is the name of a layer, the size of the map, and every change of the list of
 * layers: a place in it means something else once the friend moved, added or
 * removed one. A thing, too: an undo by the friend asks whether it was changed.
 * `null` for a command that asks nothing. Tiles are not lifted, their history
 * knows what lies where; only a layer that came back with a stroke is.
 */

import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { putThing, rememberTaken } from '../services/friends-work.ts'
import { snapshotLayerContent } from '../services/layer-content.service.ts'
import { placementById } from '../services/map-lookup.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { DuplicateLayerCommand, RemoveLayerCommand } from './layer-content.command.ts'
import { AddLayerCommand, RenameLayerCommand } from './layer-lifecycle.command.ts'
import { ReorderLayerCommand, SetLayerPlaneCommand } from './layer-order.command.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from './object-placement.command.ts'
import { paintsOnTaken, TileCommand } from './paint-tile.command.ts'
import { liftResize, ResizeMapCommand } from './resize-map.command.ts'
import type { Command } from './types.ts'

/**
 * Puts back what `command` is about to change, in whichever direction, as it is
 * at this moment. In the scene it is then applied to: each edit of a map that is
 * not on screen has a scene of its own.
 */
export function liftNow(scene: Scene, command: Command): Command | null {
  if (command instanceof RenameLayerCommand) return command.nameNow(scene)
  if (!(scene instanceof MapScene) || !scene.mapResource?.mapData) return null
  if (command instanceof TileCommand && !paintsOnTaken(scene, command)) return null
  const lift = liftWhatIs(scene, command)
  const forget = rememberTaken(scene)
  return as(command, (on) => {
    lift?.apply(on)
    if (on instanceof MapScene) forget(on)
  })
}

function liftWhatIs(scene: MapScene, command: Command): Command | null {
  if (command instanceof ResizeMapCommand) return liftResize(scene, command)
  if (command instanceof AddLayerCommand) {
    const now = placeOf(scene, command.payload.layer.id)
    return now ? new AddLayerCommand({ layer: { ...now.layer }, index: now.index }) : inverse(command)
  }
  if (command instanceof DuplicateLayerCommand || command instanceof RemoveLayerCommand) {
    const content = snapshotLayerContent(scene, command.payload.layer.id)
    return content ? new DuplicateLayerCommand(content) : new RemoveLayerCommand(command.payload)
  }
  if (command instanceof ReorderLayerCommand || command instanceof SetLayerPlaneCommand) {
    const { layerId } = command.payload
    const now = placeOf(scene, layerId)
    if (!now) return null
    const { index } = now
    if (command instanceof ReorderLayerCommand) return new ReorderLayerCommand({ layerId, index, previousIndex: index })
    const { plane } = command.payload
    const back = { layerId, plane, previousPlane: now.layer.plane, index, previousIndex: index }
    return inverse(new SetLayerPlaneCommand(back))
  }
  if (command instanceof PlaceObjectCommand || command instanceof RemoveObjectCommand) {
    const { id } = command.payload.placement
    const now = placementById(scene.mapResource.mapData, id)
    return putBack(command, id, now)
  }
  return null
}

/** Puts back what was there when `command` was made. */
export function liftOf(command: Command): Command | null {
  if (command instanceof PlaceObjectCommand || command instanceof RemoveObjectCommand) {
    const { placement, replaced } = command.payload
    return putBack(command, placement.id, command instanceof RemoveObjectCommand ? placement : replaced)
  }
  const asks =
    command instanceof RenameLayerCommand ||
    command instanceof AddLayerCommand ||
    command instanceof DuplicateLayerCommand ||
    command instanceof RemoveLayerCommand ||
    command instanceof ReorderLayerCommand ||
    command instanceof SetLayerPlaneCommand ||
    command instanceof ResizeMapCommand
  if (!asks) return null
  if (command instanceof ResizeMapCommand) return as(command, (scene) => command.revert(scene, { isLift: true }))
  if (!(command instanceof RenameLayerCommand)) return inverse(command)
  const { layerId, name, previousName } = command.payload
  return new RenameLayerCommand({ layerId, name: previousName, previousName: name })
}

function putBack(command: Command, id: string, thing: ObjectPlacement | undefined): Command {
  return as(command, (scene) => {
    if (scene instanceof MapScene) putThing(scene, id, thing)
  })
}

function inverse(command: Command): Command {
  return as(command, (scene) => command.revert(scene))
}

/** Never leaves this app and is never taken back, so it needs no kind of its own. */
function as({ kind, label, payload }: Command, apply: (scene: Scene) => void): Command {
  return { kind, label, payload, apply, revert: () => {} }
}

function placeOf({ mapResource }: MapScene, layerId: string) {
  const layers = mapResource?.mapData?.layers ?? []
  const index = layers.findIndex(({ id }) => id === layerId)
  return index < 0 ? null : { layer: layers[index], index }
}
