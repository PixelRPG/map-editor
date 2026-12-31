import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { TileCommand } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'

/**
 * Whether `command` may change a map whose world is alive, and crosses to those
 * who play along (`play/edit`): the ground, and a thing that is placed, changed
 * or removed (`services/thing-in-run.ts` says what becomes of its body). A layer
 * or the size of the map is what every body stands on, and waits.
 */
export function mayChangeInRun(command: Command): boolean {
  return [TileCommand, PlaceObjectCommand, RemoveObjectCommand].some((kind) => command instanceof kind)
}
