import type { EntityDefinition, GameProjectData } from '@pixelrpg/engine'
import type { PlaceLetters } from '@pixelrpg/engine/stage'

import { lootWords } from './building/loot.ts'
import { roundWords } from './building/rounds.ts'
import type { ThingThere } from './game-facts.ts'

/** What somebody does by themselves, and what is left of an enemy: no letter and no picture shows it. */
export const byThemselves = (entity: EntityDefinition, data: GameProjectData): string[] => [
  ...roundWords(entity),
  ...lootWords(entity, data),
]

/** {@link byThemselves} for all who are on this part of the map now, a line for each. */
export function ownWayLines(
  { things: seen }: Pick<PlaceLetters, 'things'>,
  things: readonly ThingThere[],
  data: GameProjectData,
): string[] {
  const here = new Set(seen.map(({ id }) => id))
  return things
    .filter(({ placementId }) => here.has(placementId))
    .flatMap(({ name, placementId, definition }) => {
      const ways = byThemselves(definition, data)
      return ways.length > 0 ? [`${name} [${placementId}] ${ways.join(', ')}.`] : []
    })
}
