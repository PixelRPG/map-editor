/**
 * A command whose undo asks what is there now must be lifted off before a
 * friend's edit goes in under it (`applyUnder`): what puts back the state
 * under it. `null` for a command that asks nothing. Tiles are not lifted, their
 * history knows what lies where.
 */

import type { Scene } from 'excalibur'
import { RenameLayerCommand } from './layer-lifecycle.command.ts'
import type { Command } from './types.ts'

/** Puts back what `command` is about to change, as it is at this moment. */
export function liftNow(scene: Scene, command: Command): Command | null {
  return command instanceof RenameLayerCommand ? command.nameNow(scene) : null
}

/** Puts back what was there when `command` was made. */
export function liftOf(command: Command): Command | null {
  if (!(command instanceof RenameLayerCommand)) return null
  const { layerId, name, previousName } = command.payload
  return new RenameLayerCommand({ layerId, name: previousName, previousName: name })
}
