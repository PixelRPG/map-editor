import type { Condition, ConditionLeaf } from '@pixelrpg/engine'

/** Whether `condition` can ever be true, when `leafCan` says it of one leaf. */
export function conditionCan(condition: Condition, leafCan: (leaf: ConditionLeaf) => boolean): boolean {
  if (!('type' in condition)) return leafCan(condition)
  if (condition.type === 'all') return condition.of.every(leafCan)
  if (condition.type === 'any') return condition.of.some(leafCan)
  // "Not" holds as long as nothing happens.
  return condition.type === 'not' || leafCan(condition)
}
