import { DuplicateLayerCommand, RemoveLayerCommand } from '../commands/layer-content.command.ts'
import { SetLayerLockedCommand, SetLayerVisibilityCommand } from '../commands/layer-flag.command.ts'
import { AddLayerCommand, RenameLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { ReorderLayerCommand, SetLayerPlaneCommand } from '../commands/layer-order.command.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import { TakeOverMapCommand } from '../commands/take-over-map.command.ts'
import type { Command, CommandDirection } from '../commands/types.ts'
import type { EventEmitter } from 'excalibur'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'

/** The `LAYER_FLAG_CHANGED` event payload shape, re-exported for callers. */
export type LayerFlagChange = EngineEventMap[EngineEvent.LAYER_FLAG_CHANGED]

/** The `LAYER_LIST_CHANGED` event payload shape, re-exported for callers. */
export type LayerListChange = EngineEventMap[EngineEvent.LAYER_LIST_CHANGED]

/**
 * Map a layer-flag command + the direction it is being applied in to the
 * `LAYER_FLAG_CHANGED` payload the host's Layers page mirrors — or `null`
 * for any command that isn't a layer-flag toggle.
 *
 * Pure counterpart of `Engine._emitLayerFlagChanged`: the engine emits
 * `LAYER_FLAG_CHANGED` after EVERY path that applies/reverts a command
 * (local execute, undo, redo, remote apply, remote revert) so the
 * inspector's eye/padlock follows changes the inspector didn't originate
 * — remote ops in particular deliberately don't emit `COMMAND_EXECUTED`.
 *
 * The reported `value` is the flag's effective value AFTER the change:
 *  - `'apply'`, `'redo'` → the command's target value (`visible` / `locked`).
 *  - `'revert'` → the captured previous value the undo restores.
 */
export function layerFlagChange(command: Command, direction: CommandDirection): LayerFlagChange | null {
  if (command instanceof SetLayerVisibilityCommand) {
    const { layerId, visible, previousVisible } = command.payload
    return { layerId, flag: 'visible', value: direction === 'revert' ? previousVisible : visible }
  }
  if (command instanceof SetLayerLockedCommand) {
    const { layerId, locked, previousLocked } = command.payload
    return { layerId, flag: 'locked', value: direction === 'revert' ? previousLocked : locked }
  }
  return null
}

/**
 * Map a command that changes the layer LIST (add, remove, duplicate,
 * rename, reorder, change of plane) to the `LAYER_LIST_CHANGED` payload
 * the host's Layers page re-reads the map on — or `null` for any other
 * command. Direction is irrelevant: apply and revert both leave the
 * list different from what the page shows, and the page reads the list
 * back from the map.
 *
 * A rename changes no position, but the page shows the name, so it
 * belongs here too — otherwise an undone or remote rename would leave
 * the row reading the old one.
 */
export function layerListChange(command: Command): LayerListChange | null {
  if (command instanceof AddLayerCommand) return { layerId: command.payload.layer.id }
  if (command instanceof DuplicateLayerCommand || command instanceof RemoveLayerCommand) {
    return { layerId: command.payload.layer.id }
  }
  if (
    command instanceof RenameLayerCommand ||
    command instanceof ReorderLayerCommand ||
    command instanceof SetLayerPlaneCommand
  ) {
    return { layerId: command.payload.layerId }
  }
  if (command instanceof TakeOverMapCommand) return { layerId: command.payload.layers[0]?.id ?? '' }
  return null
}

/**
 * Map a command that places, changes or removes a thing to the
 * `PLACEMENTS_CHANGED` payload, or `null` for any other command. A move and
 * a changed override are placements of the same id, so they count. A new size
 * that takes things along or brings them back names one of them, and so does a
 * map that was taken over (`isWhole`): whoever hears it reads all of them again.
 */
export function placementsChange(command: Command): { placementId: string; isWhole?: true } | null {
  if (command instanceof PlaceObjectCommand || command instanceof RemoveObjectCommand) {
    return { placementId: command.payload.placement.id }
  }
  if (command instanceof TakeOverMapCommand) {
    return { placementId: command.payload.objectPlacements?.[0]?.id ?? '', isWhole: true }
  }
  const cut = command instanceof ResizeMapCommand ? command.payload.gone?.things[0] : undefined
  return cut ? { placementId: cut.id } : null
}

/**
 * Tell the host what a command changed that it lists itself: a layer flag,
 * the layer list, the things on the map. Every path that applies or reverts
 * a command ends with this, a tap on the canvas included.
 */
export function mirrorChange(
  events: EventEmitter<EngineEventMap>,
  command: Command,
  direction: CommandDirection,
  byPeer = false,
): void {
  const flag = layerFlagChange(command, direction)
  if (flag) events.emit(EngineEvent.LAYER_FLAG_CHANGED, flag)
  const list = layerListChange(command)
  if (list) events.emit(EngineEvent.LAYER_LIST_CHANGED, list)
  const things = placementsChange(command)
  if (things) events.emit(EngineEvent.PLACEMENTS_CHANGED, { ...things, byPeer })
}
