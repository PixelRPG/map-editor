import type { ActionData } from '../types/data/ActionData.ts'

type IfAction = Extract<ActionData, { type: 'if' }>
type TakeItem = Extract<ActionData, { type: 'take-item' }>

/**
 * The step of `block` with which somebody gets for good what the block asks for:
 * a `take-item` in "Then" that is only for the first time. Once it ran, the bag
 * no longer holds the item and the question is still answered. `null` for a
 * block that wants the item every time, or asks for anything else.
 */
export function handedOverFor({ condition, then }: IfAction): TakeItem | null {
  if (!('type' in condition) || condition.type !== 'has-item') return null
  const { itemId } = condition
  const isIt = (step: ActionData): step is TakeItem =>
    step.type === 'take-item' && step.once === true && step.itemId === itemId
  return then.find(isIt) ?? null
}
