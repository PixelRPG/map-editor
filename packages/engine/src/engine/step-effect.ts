/** What undoing or doing a step again still does, now that others may have changed the map and the project. */

import type { Command } from '../commands/index.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { TileCommand } from '../commands/paint-tile.command.ts'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import { editNameOf } from '../services/edit-names.ts'
import { tileHistoryOf } from '../services/tile-history.ts'
import { boundsOf } from '../services/map-bounds.ts'
import type { MapData } from '../types/data/index.ts'
import type { ProjectContent } from '../utils/edit-histories.ts'

/**
 * `command` without what would bring back something the project has no more: a
 * tile of a removed sheet or a thing that is no longer in the library. Both
 * would be on the map and not to be seen. `null` when nothing is left, for a
 * change of the map's size that would cut off what somebody else made there, and
 * for an edit the map does not have any more (`TakeOverMapCommand`).
 */
export function stillPossible(
  command: Command,
  direction: 'redo' | 'revert',
  project: ProjectContent,
  map: MapData | null | undefined,
): Command | null {
  if (map && tileHistoryOf(map).isLost(editNameOf(command))) return null
  if (command instanceof TileCommand) {
    return command.withSheets((id) => project.hasSheet(id), direction, map ? tileHistoryOf(map) : null)
  }
  if (command instanceof ResizeMapCommand) return map && !command.wouldTakeOthers(map, direction) ? command : null
  const brings = direction === 'revert' ? RemoveObjectCommand : PlaceObjectCommand
  if (!(command instanceof brings)) return command
  // A changed thing is still there, so its kind is too.
  const { placement, replaced } = command.payload
  return replaced || !placement.defId || project.hasEntity(placement.defId) ? command : null
}

/** All of a map but its tiles, as one text: two of them tell whether a step did anything. */
export function outlineOf(map: MapData | null | undefined): string {
  if (!map) return ''
  const layers = map.layers.map((layer) => ({ ...layer, sprites: undefined }))
  return JSON.stringify([boundsOf(map), layers, map.objectPlacements, map.zones])
}
