import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import { liftNow } from '../commands/lift.ts'
import { TileCommand } from '../commands/paint-tile.command.ts'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import { runEdit } from '../commands/run-edit.ts'
import type { Command, CommandDirection, CommandRegistry, Operation } from '../commands/types.ts'
import { EventEmitter, type Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { editNameOf, nameEdit } from '../services/tile-history.ts'
import type { EngineEventMap } from '../types/index.ts'

/** What an `Operation` asks for, with its command built. */
export interface DecodedOperation {
  readonly command: Command
  readonly direction: CommandDirection
  /** Who began the edit when it was not the sender, e.g. its AI. Attribution only. */
  readonly origin?: string
}

/** Rebuild the command of an inbound op, or `null` (said on the console) when its kind is unknown. */
export function decodeOperation(
  op: Pick<Operation, 'kind' | 'payload' | 'direction' | 'origin' | 'edit'>,
  registry: CommandRegistry = BUILT_IN_COMMANDS,
): DecodedOperation | null {
  const factory = registry[op.kind]
  if (!factory) {
    console.warn(`[sync] unknown command kind: ${op.kind}`)
    return null
  }
  const command = factory(op.payload)
  if (typeof op.edit === 'string') nameEdit(command, op.edit)
  return {
    command,
    direction: op.direction === 'revert' || op.direction === 'redo' ? op.direction : 'apply',
    ...(typeof op.origin === 'string' ? { origin: op.origin } : {}),
  }
}

/** An edit of our own that lies on top of what a peer sends. */
export interface OwnEdit extends DecodedOperation {
  /** Puts back what it changed, see `commands/lift.ts`. */
  lift: Command | null
}

/**
 * Do `edit` as if it had come before `own` (oldest first). A tile edit goes in
 * below our own ones that are new. What else we did is done anew on top; a
 * command whose undo asks what is there is lifted off first, since a second
 * time on its own result would not do.
 */
export function applyUnder(scene: Scene, edit: DecodedOperation, own: readonly OwnEdit[]): void {
  const isTiles = ({ command }: OwnEdit) => command instanceof TileCommand
  // Only a new edit has a place in the order; an undo of an older one says nothing about it.
  const laysTiles = ({ command, direction }: OwnEdit) =>
    direction === 'apply' && (command instanceof TileCommand || command instanceof ResizeMapCommand)
  const painted = own.filter(laysTiles)
  const others = own.filter((mine) => !isTiles(mine))
  for (const { lift } of others.toReversed()) lift?.apply(scene)
  runEdit(edit.command, edit.direction, scene, { below: new Set(painted.map(({ command }) => editNameOf(command))) })
  for (const mine of others) {
    mine.lift = liftNow(scene, mine.command)
    const later = painted.slice(painted.findLastIndex((edit) => own.indexOf(edit) <= own.indexOf(mine)) + 1)
    runEdit(mine.command, mine.direction, scene, { below: new Set(later.map(({ command }) => editNameOf(command))) })
  }
}

/** A map nobody looks at: commands change its data, and no thing is brought to life for it. */
class ClosedMapScene extends MapScene {
  override spawnPlacement(): void {}
  override despawnPlacement(): void {}
}

/**
 * Apply an op to a map that is open in no engine, so its data ends up as if
 * the map had been open. Runs the very same command: a second way to apply
 * one would sooner or later answer differently.
 */
export function applyToClosedMap(map: MapResource, edit: DecodedOperation, own: readonly OwnEdit[] = []): void {
  map.openForData()
  const scene = new ClosedMapScene(map, new EventEmitter<EngineEventMap>())
  try {
    applyUnder(scene, edit, own)
  } finally {
    map.releaseTileMaps()
  }
}
