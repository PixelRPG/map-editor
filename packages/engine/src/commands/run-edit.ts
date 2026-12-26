import type { Scene } from 'excalibur'
import { TileCommand } from './paint-tile.command.ts'
import { ResizeMapCommand } from './resize-map.command.ts'
import type { GroundPlace } from '../services/tile-history.ts'
import { type Command, type CommandDirection, runCommand } from './types.ts'

/**
 * Do one step of the op-log on a map. Everything that is a step, somebody's own
 * or a friend's, comes through here: a tile edit then goes into the history of
 * the map, which merely drawing it does not do. Options as in {@link TileCommand.make}.
 */
export function runEdit(
  command: Command,
  direction: CommandDirection,
  scene: Scene,
  how?: Parameters<TileCommand<{ layerId: string }>['make']>[1] & GroundPlace,
): void {
  if (direction === 'apply' && command instanceof TileCommand) command.make(scene, how)
  else if (command instanceof ResizeMapCommand) {
    if (direction === 'revert') command.revert(scene, how)
    else command.make(scene, how)
  } else runCommand(command, direction, scene)
}
