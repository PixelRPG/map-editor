import type { ComponentData, EntityState } from '../types/data/index.ts'

/** Who has one of these goes about. */
const WALKERS: ReadonlySet<string> = new Set(['movement', 'npc-route', 'hostile'])

/** Whether a thing made of `list` stands in the way. */
export const isBlocking = (list: readonly ComponentData[]): boolean =>
  list.some((data) => data.type === 'collision' && (data as { blocking?: unknown }).blocking !== false)

const isLettingThrough = (list: readonly ComponentData[]): boolean =>
  list.some((data) => data.type === 'collision' && (data as { blocking?: unknown }).blocking === false)

/**
 * Whether a thing is a gate: it stands in the way, and one of its states opens
 * it. Nobody who walks is one, whatever they turn into.
 */
export function opensTheWay(base: readonly ComponentData[], states: readonly EntityState[] | undefined): boolean {
  if (!isBlocking(base) || !states?.some((state) => isLettingThrough(state.components))) return false
  return !base.some(({ type }) => WALKERS.has(type))
}
