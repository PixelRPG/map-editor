import { TileCommand } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'

/**
 * Whether `command` may change a map whose world is alive, and crosses to those
 * who play along (`play/edit`): the ground. A thing is a body there that walks
 * and remembers, a layer or the size of the map is what every body stands on.
 */
export function mayChangeInRun(command: Command): boolean {
  return command instanceof TileCommand
}
