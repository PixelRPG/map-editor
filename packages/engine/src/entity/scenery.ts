import type { EntityDefinition } from '../types/data/index.ts'

const FOR_THE_EYE: ReadonlySet<string> = new Set(['visual', 'collision'])

/**
 * Whether a thing is only there to look at: a picture, maybe in the way, and
 * nothing it does or can turn into. Grass and stones placed as things are.
 */
export function isScenery(def: Pick<EntityDefinition, 'components' | 'states'>): boolean {
  return !def.states?.length && def.components.every(({ type }) => FOR_THE_EYE.has(type))
}
