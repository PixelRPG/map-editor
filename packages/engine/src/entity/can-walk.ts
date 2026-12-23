import type { EntityDefinition } from '../types/data/index.ts'
import type { MovementData } from './specs/movement.ts'
import { DEFAULT_TILES_PER_SEC } from './specs/movement.ts'

/**
 * Whether a thing of this definition can be walked by a move route: it has
 * `movement` with a speed above 0, by itself or in one of its states. A state
 * counts because it may be the one that holds when the route starts.
 */
export function definitionCanWalk(def: Pick<EntityDefinition, 'components' | 'states'>): boolean {
  return [def.components, ...(def.states ?? []).map((state) => state.components)].some((components) =>
    components.some((c) => c.type === 'movement' && ((c as MovementData).tilesPerSec ?? DEFAULT_TILES_PER_SEC) > 0),
  )
}
