import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import type { Command, CommandRegistry, Operation } from '../commands/types.ts'
import { EventEmitter } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { EngineEventMap } from '../types/index.ts'

/** What an `Operation` asks for, with its command built. */
export interface DecodedOperation {
  readonly command: Command
  readonly direction: 'apply' | 'revert'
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
    direction: op.direction === 'revert' ? 'revert' : 'apply',
    ...(typeof op.origin === 'string' ? { origin: op.origin } : {}),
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
export function applyToClosedMap(map: MapResource, { command, direction }: DecodedOperation): void {
  map.openForData()
  const scene = new ClosedMapScene(map, new EventEmitter<EngineEventMap>())
  try {
    if (direction === 'revert') command.revert(scene)
    else command.apply(scene)
  } finally {
    map.releaseTileMaps()
  }
}
