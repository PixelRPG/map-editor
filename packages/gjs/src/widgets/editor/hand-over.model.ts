import type { ActionData, Condition } from '@pixelrpg/engine'

import { type ActionPath, bodyList } from './action-list-path.model.ts'
import { itemQty } from './condition-model.ts'
import { collectActionIds, type IfAction, isReward, makeActionId, setIfCondition } from './event-action-model.ts'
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

const takeAway = (id: string, { itemId, qty }: { itemId: string; qty: number }, once = false): TakeItem => ({
  id,
  type: 'take-item',
  itemId,
  ...(qty > 1 && { qty }),
  ...(once && { once }),
})

function withOnce(action: ActionData, once: boolean): ActionData {
  const { once: _, ...every } = action
  return once ? { ...action, once } : (every as ActionData)
}

/** `list` with what one gets for the item only the first time, or as often as the item is handed over. */
function withRewards(list: readonly ActionData[], once: boolean): ActionData[] {
  return list.map((action) => {
    if (action.type === 'if') {
      const { then, otherwise } = action
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      return { ...action, then: withRewards(then, once), ...(otherwise && { otherwise: withRewards(otherwise, once) }) }
    }
    return isReward(action.type) ? withOnce(action, once) : action
  })
}

/** Whether "Then" takes the item the question asks for; `null` where there is nothing to hand over. */
export function isHandedOver(block: IfAction, items: readonly ItemChoice[]): boolean | null {
  const asked = askedFor(block.condition, items)
  return asked && block.then.some((action) => takes(action, asked.itemId))
}

/** Whether the item is wanted at every visit; `null` where nothing is handed over. */
export function isWantedEveryTime(block: IfAction, items: readonly ItemChoice[]): boolean | null {
  const asked = isHandedOver(block, items) ? askedFor(block.condition, items) : null
  return asked && !block.then.some((action) => takes(action, asked.itemId) && action.once)
}

/**
 * `block` wanting the item at every visit, as a shopkeeper does, or once and for all. That is the "only the
 * first time" of the step that takes it: the save remembers it for each thing, and the game then goes on with
 * "Then" (`handedOverFor` in the engine). What one gets for the item goes along, or it could be had for nothing.
 */
export function withEveryTime(block: IfAction, items: readonly ItemChoice[], every: boolean): IfAction {
  const asked = askedFor(block.condition, items)
  if (!asked || isWantedEveryTime(block, items) !== !every) return block
  const then = block.then.map((action) => (takes(action, asked.itemId) ? withOnce(action, !every) : action))
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  return { ...block, then: withRewards(then, !every) }
}

/** How often the block a new step at `path` stands in gets its item, if one is handed over there. */
export function handsOverAt(
  root: ActionData[],
  path: ActionPath,
  items: readonly ItemChoice[],
): 'once' | 'every-time' | null {
  let list: ActionData[] | undefined = root
  let found: 'once' | 'every-time' | null = null
  for (const { action: id, body } of path) {
    const action: ActionData | undefined = list?.find((held) => held.id === id)
    if (!action) return null
    const every = action.type === 'if' && body === 'then' ? isWantedEveryTime(action, items) : null
    if (every !== null) found = every ? 'every-time' : 'once'
    // What is repeated has its own number.
    if (action.type === 'repeat') found = null
    list = bodyList(action, body)
  }
  return found
}

/**
 * `block` with or without the step that takes the item: an ordinary "Your hero gives an item away"
 * in "Then", so no data is new. It comes first, since a list may end early. With `once` that is enough for good.
 */
export function withHandOver(
  block: IfAction,
  items: readonly ItemChoice[],
  on: boolean,
  newId: string,
  once = false,
): IfAction {
  const asked = askedFor(block.condition, items)
  if (!asked || isHandedOver(block, items) === on) return block
  const then = on
    ? [takeAway(newId, asked, once), ...(once ? withRewards(block.then, once) : block.then)]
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
    if (!asked) return []
    // Who got the first item has not got this one: the save knows the step by its id.
    const isOther = action.once && asked.itemId !== last.itemId
    const id = isOther ? makeActionId('take-item', collectActionIds(block)) : action.id
    return [takeAway(id, asked, action.once)]
  })
  return { ...next, then }
}
