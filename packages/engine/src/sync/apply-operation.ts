import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import { liftNow } from '../commands/lift.ts'
import { DuplicateLayerCommand } from '../commands/layer-content.command.ts'
import { AddLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { ReorderLayerCommand, SetLayerPlaneCommand } from '../commands/layer-order.command.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { layersOfEdit, TileCommand } from '../commands/paint-tile.command.ts'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import { runEdit } from '../commands/run-edit.ts'
import { TakeOverMapCommand } from '../commands/take-over-map.command.ts'
import type { Command, CommandDirection, CommandRegistry, Operation } from '../commands/types.ts'
import { EventEmitter, type Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { noteFriend } from '../services/friends-work.ts'
import { editNameOf, nameEdit } from '../services/tile-history.ts'
import type { EngineEventMap } from '../types/index.ts'

/** What an `Operation` asks for, with its command built. */
export interface DecodedOperation {
  readonly command: Command
  readonly direction: CommandDirection
  /** Who began the edit when it was not the sender, e.g. its AI. Attribution only. */
  readonly origin?: string
  /** It came from the other person. */
  readonly isFriends?: true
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
    isFriends: true,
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
  if (edit.command instanceof TakeOverMapCommand) {
    takeOverUnder(scene, edit.command, own)
    return
  }
  const isTiles = ({ command }: OwnEdit) => command instanceof TileCommand
  // Only a new edit has a place in the order; an undo of an older one says nothing about it.
  const laysTiles = ({ command, direction }: OwnEdit) =>
    direction === 'apply' && (command instanceof TileCommand || command instanceof ResizeMapCommand)
  const painted = own.filter(laysTiles)
  // An undo that asks what is on a layer must not find what we painted there later.
  const isAsked = [edit, ...own].some(asksWhatIsOn) || own.some((mine) => isTiles(mine) && mine.lift)
  const others = isAsked ? own : own.filter((mine) => !isTiles(mine))
  for (const { command, direction, lift } of others.toReversed()) {
    if (command instanceof TileCommand) command.setAside(scene, direction)
    lift?.apply(scene)
  }
  if (edit.isFriends) note(scene, edit.command)
  const below = new Set(painted.map(({ command }) => editNameOf(command)))
  runEdit(edit.command, edit.direction, scene, { below })
  for (const mine of others) {
    mine.lift = liftNow(scene, mine.command)
    if (mine.command instanceof TileCommand) {
      mine.command.putOnTop(scene, mine.direction)
      continue
    }
    const later = painted.slice(painted.findLastIndex((edit) => own.indexOf(edit) <= own.indexOf(mine)) + 1)
    runEdit(mine.command, mine.direction, scene, { below: new Set(later.map(({ command }) => editNameOf(command))) })
  }
}

/** The copy has none of `own` in it, neither the tiles nor their past, so there is nothing to lift off. */
function takeOverUnder(scene: Scene, copy: TakeOverMapCommand, own: readonly OwnEdit[]): void {
  copy.apply(scene)
  for (const mine of own) {
    mine.lift = liftNow(scene, mine.command)
    runEdit(mine.command, mine.direction, scene)
  }
}

function asksWhatIsOn({ command, direction }: DecodedOperation): boolean {
  const isNewLayer = command instanceof AddLayerCommand || command instanceof DuplicateLayerCommand
  return direction === 'revert' && isNewLayer && command.payload.ifLike !== undefined
}

/** So that an undo of ours knows later what the friend had a hand in. */
function note(scene: Scene, command: Command): void {
  const map = scene instanceof MapScene ? scene.mapResource?.mapData : null
  if (!map) return
  if (command instanceof TileCommand) noteFriend(map, { layerIds: layersOfEdit(command) })
  else if (command instanceof PlaceObjectCommand || command instanceof RemoveObjectCommand) {
    const { placement, replaced } = command.payload
    noteFriend(map, { thingId: placement.id, layerIds: [placement.layerId, replaced?.layerId ?? placement.layerId] })
  } else if (command instanceof ReorderLayerCommand || command instanceof SetLayerPlaneCommand) {
    noteFriend(map, { moved: command.payload.layerId })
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
  onClosedMap(map, (scene) => applyUnder(scene, edit, own))
}

/** Do something with a map that is open in no engine, as if it were on screen. */
export function onClosedMap<T>(map: MapResource, work: (scene: MapScene) => T): T {
  map.openForData()
  const scene = new ClosedMapScene(map, new EventEmitter<EngineEventMap>())
  try {
    return work(scene)
  } finally {
    map.releaseTileMaps()
  }
}
