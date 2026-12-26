import { type Condition, isCondition } from '../types/data/Condition.ts'
import type { ComponentData } from '../types/data/EntityDefinition.ts'

/** What `components` say about when their thing is there; `undefined` = always, as while it is not finished. */
export function presenceCondition(components: readonly ComponentData[]): Condition | undefined {
  const when = components.find(({ type }) => type === 'presence')?.when
  return isCondition(when) ? when : undefined
}
