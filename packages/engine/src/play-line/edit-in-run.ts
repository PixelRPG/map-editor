import { DuplicateLayerCommand, RemoveLayerCommand } from '../commands/layer-content.command.ts'
import { SetLayerLockedCommand, SetLayerVisibilityCommand } from '../commands/layer-flag.command.ts'
import { AddLayerCommand, RenameLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { ReorderLayerCommand, SetLayerPlaneCommand } from '../commands/layer-order.command.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { TileCommand } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'
import { EditZoneCommand, PaintZoneCommand } from '../commands/zone.command.ts'
import type { Scene } from 'excalibur'
import { areFriendsIn } from '../services/building-alone.ts'
import { isBuiltInRun, isWorldAlive } from '../services/runtime-mode.ts'
import { EDITS } from './game-words.ts'

/** A function, for a command and what runs it import each other: the classes are there once it is called. */
const kindsInRun = () => [
  TileCommand,
  // `services/thing-in-run.ts` says what becomes of its body.
  PlaceObjectCommand,
  RemoveObjectCommand,
  AddLayerCommand,
  DuplicateLayerCommand,
  RemoveLayerCommand,
  RenameLayerCommand,
  ReorderLayerCommand,
  SetLayerPlaneCommand,
  SetLayerVisibilityCommand,
  SetLayerLockedCommand,
  PaintZoneCommand,
  EditZoneCommand,
]

/**
 * Whether `command` may change a map whose world is alive, and crosses to those
 * who play along (`play/edit`): the ground, a thing, a layer and an area. The size
 * of the map is what every body stands on, and waits.
 */
export function mayChangeInRun(command: Command): boolean {
  return kindsInRun().some((kind) => command instanceof kind)
}

/**
 * Whether an edit of the project of this `kind` (`__project/…`) counts at once for everybody who plays on `scene`. While
 * friends play, the rest waits for the next run, see `EDITS`.
 */
export function mayChangeProjectNow(scene: Scene, kind: string): boolean {
  return !isWorldAlive(scene) || !areFriendsIn(scene.engine) || Object.hasOwn(EDITS, kind)
}

/** Whether `command` may be done on `scene` now. Whoever builds alone in a run changes everything, as outside of one. */
export function mayEditNow(scene: Scene, command: Command): boolean {
  return !isBuiltInRun(scene) || !areFriendsIn(scene.engine) || mayChangeInRun(command)
}
