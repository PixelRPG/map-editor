import { Logger } from 'excalibur'
import type { ItemDefinition } from '../types/data/items.ts'

/**
 * Whether `itemId` is an item of the project that anybody can still get. A new chest or pickup names none
 * yet: whoever would give it then reports `ITEM_MISSING` and gives nothing.
 */
export function isDeclaredItem(items: readonly ItemDefinition[], itemId: string): boolean {
  if (items.some(({ id, isGone }) => id === itemId && !isGone)) return true
  Logger.getInstance().warn(`[items] nothing is given: "${itemId}" is not an item of the project`)
  return false
}
