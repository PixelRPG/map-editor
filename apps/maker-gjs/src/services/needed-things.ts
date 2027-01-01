import {
  findArrivals,
  findPersonUsages,
  type GameProjectData,
  type MapData,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import { thingsInSteps } from './things-steps-need.ts'

/**
 * The ids of the things on maps that something else in the game is about: a step of a scene, a task or a
 * condition that asks whether one talked to them, and what lies where one comes in from elsewhere. A door is not
 * needed for that: whoever comes out of it stands there as well without it.
 */
export function thingsNeeded(project: GameProjectData, maps: readonly MapData[]): ReadonlySet<string> {
  const needed = new Set(thingsInSteps({ project, maps, characterIds: [] }))
  const askedAbout = new Set(findPersonUsages(project, maps).map(({ entityId }) => entityId))
  const arrivals = new Set(findArrivals(project, maps).map(({ mapId, tileX, tileY }) => `${mapId} ${tileX},${tileY}`))
  for (const { id: mapId, objectPlacements = [] } of maps) {
    for (const placement of objectPlacements) {
      const thing = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      if (!thing) continue
      const isDoor = thing.components.some(({ type }) => type === 'teleport')
      const isEntered = !isDoor && arrivals.has(`${mapId} ${placement.tileX},${placement.tileY}`)
      if (isEntered || askedAbout.has(thing.id) || askedAbout.has(placement.defId ?? '')) needed.add(placement.id)
    }
  }
  return needed
}
