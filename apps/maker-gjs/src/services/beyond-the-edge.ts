import { type ComponentData, isInBounds, resolvePlacementDefinition } from '@pixelrpg/engine'

import type { Lacking } from './mend-library.ts'
import { componentsOf } from './own-lists.ts'
import { goesAbout, startsAlone } from './reach/reach-world.ts'
import { thingsInSteps } from './things-steps-need.ts'
import type { UsageOwnersInput } from './usage-owner.model.ts'

/**
 * What stands beyond the edge of its map, where the hero never gets: somebody
 * wrote the wrong numbers, for the editor puts nothing there.
 *
 * Who waits there for their turn is no fault: whoever goes about by themselves,
 * whatever sets off without the hero, and who a step is about, as when a scene
 * lets somebody walk in from outside.
 */
export function beyondTheEdge(input: UsageOwnersInput): Lacking['placed'] {
  const inSteps = thingsInSteps(input)
  return input.maps.flatMap((map) =>
    (map.objectPlacements ?? []).flatMap((placement) => {
      const { id, tileX, tileY } = placement
      if (isInBounds(map, tileX, tileY) || inSteps.has(id)) return []
      const thing = resolvePlacementDefinition(placement, input.project.entityLibrary ?? [])
      if (!thing || hasItsTurn(componentsOf(thing))) return []
      return [{ mapId: map.id, placementId: id, name: thing.name }]
    }),
  )
}

const hasItsTurn = (components: readonly ComponentData[]): boolean =>
  startsAlone(components) || components.some(goesAbout)
