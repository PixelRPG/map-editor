/**
 * Commands whose undo asks what is there now must be lifted off before a
 * friend's edit goes in under them (`applyUnder`): what puts back the state
 * under them. `null` for a command that asks nothing.
 */

import type { Scene } from 'excalibur'
import { RenameLayerCommand } from './layer-lifecycle.command.ts'
import { cellsBefore, cellsNow } from './paint-tile.command.ts'
import type { Command } from './types.ts'

/** Puts back what `command` is about to change, as it is at this moment. */
export function liftNow(scene: Scene, command: Command): Command | null {
  return command instanceof RenameLayerCommand ? command.nameNow(scene) : cellsNow(scene, command)
}

/** Puts back what was there when `command` was made. */
export function liftOf(command: Command): Command | null {
  if (!(command instanceof RenameLayerCommand)) return cellsBefore(command)
  const { layerId, name, previousName } = command.payload
  return new RenameLayerCommand({ layerId, name: previousName, previousName: name })
}
