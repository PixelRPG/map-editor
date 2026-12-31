import { type ActionData, blockBodies, isInBounds, type MapBounds } from '@pixelrpg/engine'

import { type InGameInput, listsInGame } from './lists-in-game.ts'
import { type UsageOwnerRow, usageOwnerLookup } from './usage-owner.model.ts'

/** Where a door or a step of a list leads, as it is written in the file. */
interface Target {
  readonly targetMapId?: unknown
  readonly targetTileX?: unknown
  readonly targetTileY?: unknown
}

/**
 * Everything that leads to a place beyond the edge of its map, each once: the
 * map got smaller, or somebody wrote the wrong numbers. The hero is nowhere
 * then, and the game cannot go on.
 */
export function leadBeyond(input: InGameInput): UsageOwnerRow[] {
  const bounds = new Map<unknown, MapBounds>(input.maps.map((map) => [map.id, map]))
  const isBeyond = ({ targetMapId, targetTileX: x, targetTileY: y }: Target): boolean => {
    const map = bounds.get(targetMapId)
    return !!map && typeof x === 'number' && typeof y === 'number' && !isInBounds(map, x, y)
  }
  const isStepBeyond = (action: ActionData): boolean =>
    (action.type === 'teleport' && isBeyond(action)) || blockBodies(action).some((body) => body.some(isStepBeyond))

  return listsInGame(input)
    .filter(
      ({ components, lists }) =>
        components.some((component) => component.type === 'teleport' && isBeyond(component as Target)) ||
        lists.some((list) => list.some(isStepBeyond)),
    )
    .map(({ place }) => place)
    .map(usageOwnerLookup(input))
}
