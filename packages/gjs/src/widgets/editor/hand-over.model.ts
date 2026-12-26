import type { ActionData, Condition } from '@pixelrpg/engine'

import { itemQty } from './condition-model.ts'
import { type IfAction, setIfCondition } from './event-action-model.ts'
import type { ItemChoice } from './item-picker.model.ts'

type TakeItem = Extract<ActionData, { type: 'take-item' }>

/** The item a plain question asks for, unless it is a key: that one stays with the player. */
function askedFor(condition: Condition, items: readonly ItemChoice[]): { itemId: string; qty: number } | null {
  if (!('type' in condition) || condition.type !== 'has-item' || !condition.itemId) return null
  if (items.find(({ value }) => value === condition.itemId)?.isKey) return null
  return { itemId: condition.itemId, qty: itemQty(condition) }
}

const takes = (action: ActionData, itemId: string): action is TakeItem =>
  action.type === 'take-item' && action.itemId === itemId

const takeAway = (id: string, { itemId, qty }: { itemId: string; qty: number }): TakeItem => ({
  id,
  type: 'take-item',
  itemId,
  ...(qty > 1 && { qty }),
})

/** Whether "Then" takes the item the question asks for; `null` where there is nothing to hand over. */
export function isHandedOver(block: IfAction, items: readonly ItemChoice[]): boolean | null {
  const asked = askedFor(block.condition, items)
  return asked && block.then.some((action) => takes(action, asked.itemId))
}

/**
 * `block` with or without the step that takes the item: an ordinary "Your hero gives an item away"
 * in "Then", so no data is new. It comes first, since a list may end early.
 */
export function withHandOver(block: IfAction, items: readonly ItemChoice[], on: boolean, newId: string): IfAction {
  const asked = askedFor(block.condition, items)
  if (!asked || isHandedOver(block, items) === on) return block
  const then = on
    ? [takeAway(newId, asked), ...block.then]
    : block.then.filter((action) => !takes(action, asked.itemId))
  return { ...block, then }
}

/** `block` asking `condition`. What is handed over stays what is asked for, and a key is not. */
export function askingFor(block: IfAction, condition: Condition, items: readonly ItemChoice[]): IfAction {
  const next = setIfCondition(block, condition)
  if (!isHandedOver(block, items) || !('type' in condition) || condition.type !== 'has-item') return next
  const last = askedFor(block.condition, items)
  const asked = askedFor(condition, items)
  const then = block.then.flatMap((action) => {
    if (!last || !takes(action, last.itemId)) return [action]
    return asked ? [takeAway(action.id, asked)] : []
  })
  return { ...next, then }
}
