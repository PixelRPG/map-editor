/**
 * A command whose result asks what is there must be lifted off before a
 * friend's edit goes in under it (`applyUnder`), and is done anew on top. That
 * is the name of a layer, the size of the map, and every change of the list of
 * layers: a place in it means something else once the friend moved, added or
 * removed one. `null` for
 * a command that asks nothing. Tiles are not lifted, their history knows what
 * lies where.
 */

import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { snapshotLayerContent } from '../services/layer-content.service.ts'
import { DuplicateLayerCommand, RemoveLayerCommand } from './layer-content.command.ts'
import { AddLayerCommand, RenameLayerCommand } from './layer-lifecycle.command.ts'
import { ReorderLayerCommand, SetLayerPlaneCommand } from './layer-order.command.ts'
import { liftResize, ResizeMapCommand } from './resize-map.command.ts'
import type { Command } from './types.ts'

/** Puts back what `command` is about to change, in whichever direction, as it is at this moment. */
export function liftNow(scene: Scene, command: Command): Command | null {
  if (command instanceof RenameLayerCommand) return command.nameNow(scene)
  if (!(scene instanceof MapScene)) return null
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
  return null
}

/** Puts back what was there when `command` was made. */
export function liftOf(command: Command): Command | null {
  const asks =
    command instanceof RenameLayerCommand ||
    command instanceof AddLayerCommand ||
    command instanceof DuplicateLayerCommand ||
    command instanceof RemoveLayerCommand ||
    command instanceof ReorderLayerCommand ||
    command instanceof SetLayerPlaneCommand ||
    command instanceof ResizeMapCommand
  if (!asks) return null
  if (!(command instanceof RenameLayerCommand)) return inverse(command)
  const { layerId, name, previousName } = command.payload
  return new RenameLayerCommand({ layerId, name: previousName, previousName: name })
}

/** Never leaves this app, so it needs no kind of its own. */
function inverse(command: Command): Command {
  return {
    kind: command.kind,
    label: command.label,
    payload: command.payload,
    apply: (scene) => command.revert(scene),
    revert: (scene) => command.apply(scene),
  }
}

function placeOf({ mapResource }: MapScene, layerId: string) {
  const layers = mapResource?.mapData?.layers ?? []
  const index = layers.findIndex(({ id }) => id === layerId)
  return index < 0 ? null : { layer: layers[index], index }
}
