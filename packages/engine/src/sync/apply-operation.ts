import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import { cellsNow } from '../commands/paint-tile.command.ts'
import {
  type Command,
  type CommandDirection,
  type CommandRegistry,
  type Operation,
  runCommand,
} from '../commands/types.ts'
import { EventEmitter, type Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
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
  op: Pick<Operation, 'kind' | 'payload' | 'direction' | 'origin'>,
  registry: CommandRegistry = BUILT_IN_COMMANDS,
): DecodedOperation | null {
  const factory = registry[op.kind]
  if (!factory) {
    console.warn(`[sync] unknown command kind: ${op.kind}`)
    return null
  }
  return {
    command: factory(op.payload),
    direction: op.direction === 'revert' || op.direction === 'redo' ? op.direction : 'apply',
    ...(typeof op.origin === 'string' ? { origin: op.origin } : {}),
  }
}

/** An edit of our own that lies on top of what a peer sends. */
export interface OwnEdit extends DecodedOperation {
  /** Puts back what its tiles covered; `null` for an edit of anything else. */
  lift: Command | null
}

/**
 * Do `edit` as if it had come before `own` (oldest first): the paint of our
 * own edits is lifted off, and they are done anew on top. An undo asks what a
 * cell holds, so doing it a second time on its own result would not do.
 */
export function applyUnder(scene: Scene, edit: DecodedOperation, own: readonly OwnEdit[]): void {
  for (const { lift } of own.toReversed()) lift?.apply(scene)
  runCommand(edit.command, edit.direction, scene)
  for (const mine of own) {
    mine.lift = cellsNow(scene, mine.command)
    runCommand(mine.command, mine.direction, scene)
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
