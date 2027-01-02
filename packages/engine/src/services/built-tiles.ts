import type { Scene } from 'excalibur'
import { DuplicateLayerCommand, RemoveLayerCommand } from '../commands/layer-content.command.ts'
import { AddLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { ReorderLayerCommand, SetLayerPlaneCommand } from '../commands/layer-order.command.ts'
import type { Command } from '../commands/types.ts'
import type { TileCoord } from './actor-tile.ts'
import { heroesIn, standingOf } from './heroes.ts'

/** A whole layer comes, goes or has another place: the ground may be another one anywhere. */
const isAnywhere = (command: Command): boolean =>
  command instanceof AddLayerCommand ||
  command instanceof DuplicateLayerCommand ||
  command instanceof RemoveLayerCommand ||
  command instanceof ReorderLayerCommand ||
  command instanceof SetLayerPlaneCommand

/** The tiles on which a hero of `scene` may have to make room after `command`: a wall came, or a bridge went. */
export function builtTiles(scene: Scene, command: Command): readonly TileCoord[] {
  if (isAnywhere(command)) return heroesIn(scene).map(standingOf)
  return command.footprint?.()?.tiles ?? []
}
