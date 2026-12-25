import {
  SetLayerLockedCommand,
  type SetLayerLockedPayload,
  SetLayerVisibilityCommand,
  type SetLayerVisibilityPayload,
} from './layer-flag.command.ts'
import { DuplicateLayerCommand, type LayerContentPayload, RemoveLayerCommand } from './layer-content.command.ts'
import {
  AddLayerCommand,
  type AddLayerPayload,
  RenameLayerCommand,
  type RenameLayerPayload,
} from './layer-lifecycle.command.ts'
import {
  ReorderLayerCommand,
  type ReorderLayerPayload,
  SetLayerPlaneCommand,
  type SetLayerPlanePayload,
} from './layer-order.command.ts'
import { type ObjectPlacementPayload, PlaceObjectCommand, RemoveObjectCommand } from './object-placement.command.ts'
import {
  EraseTileCommand,
  FillTileCommand,
  type FillTilePayload,
  PaintCellsCommand,
  type PaintCellsPayload,
  PaintTileCommand,
  type PaintTilePayload,
} from './paint-tile.command.ts'
import { ResizeMapCommand, type ResizeMapPayload } from './resize-map.command.ts'
import type { CommandRegistry } from './types.ts'
import { EditZoneCommand, type EditZonePayload, PaintZoneCommand, type PaintZonePayload } from './zone.command.ts'

/**
 * Default command registry — keyed by `Command.kind`. The
 * {@link SessionController} consults this on every inbound
 * `Operation` to reconstruct the concrete command class before
 * calling `Engine.applyRemote`.
 *
 * Consumers can layer additional factories on top by spreading:
 *
 * ```ts
 * const registry: CommandRegistry = {
 *   ...BUILT_IN_COMMANDS,
 *   [MyCustomCommand.KIND]: (p) => new MyCustomCommand(p as MyPayload),
 * }
 * ```
 *
 * The `unknown` payload is the cost of a discriminated dispatch
 * across an open registry; each factory narrows on entry.
 */
export const BUILT_IN_COMMANDS: CommandRegistry = {
  [PaintTileCommand.KIND]: (payload) => new PaintTileCommand(payload as PaintTilePayload),
  [EraseTileCommand.KIND]: (payload) => new EraseTileCommand(payload as Omit<PaintTilePayload, 'spriteId'>),
  [FillTileCommand.KIND]: (payload) => new FillTileCommand(payload as FillTilePayload),
  // `tile.cells` was `tile.stamp` until TERRAIN.md §7.1 widened it to a
  // sprite LIST per cell. The old kind was removed rather than kept
  // beside its successor — the format is pre-release, and two kinds for
  // one concept is the parallel state the widening existed to avoid.
  [PaintCellsCommand.KIND]: (payload) => new PaintCellsCommand(payload as PaintCellsPayload),
  [PlaceObjectCommand.KIND]: (payload) => new PlaceObjectCommand(payload as ObjectPlacementPayload),
  [RemoveObjectCommand.KIND]: (payload) => new RemoveObjectCommand(payload as ObjectPlacementPayload),
  [SetLayerVisibilityCommand.KIND]: (payload) => new SetLayerVisibilityCommand(payload as SetLayerVisibilityPayload),
  [SetLayerLockedCommand.KIND]: (payload) => new SetLayerLockedCommand(payload as SetLayerLockedPayload),
  [AddLayerCommand.KIND]: (payload) => new AddLayerCommand(payload as AddLayerPayload),
  [ReorderLayerCommand.KIND]: (payload) => new ReorderLayerCommand(payload as ReorderLayerPayload),
  [SetLayerPlaneCommand.KIND]: (payload) => new SetLayerPlaneCommand(payload as SetLayerPlanePayload),
  [RenameLayerCommand.KIND]: (payload) => new RenameLayerCommand(payload as RenameLayerPayload),
  [DuplicateLayerCommand.KIND]: (payload) => new DuplicateLayerCommand(payload as LayerContentPayload),
  [RemoveLayerCommand.KIND]: (payload) => new RemoveLayerCommand(payload as LayerContentPayload),
  [PaintZoneCommand.KIND]: (payload) => new PaintZoneCommand(payload as PaintZonePayload),
  [EditZoneCommand.KIND]: (payload) => new EditZoneCommand(payload as EditZonePayload),
  // A copy: a step looks again at what it cut each time, and what was sent must stay as it was.
  [ResizeMapCommand.KIND]: (payload) => new ResizeMapCommand({ ...(payload as ResizeMapPayload) }),
}
