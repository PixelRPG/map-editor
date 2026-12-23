import { Logger } from 'excalibur'
import type { ItemDefinition } from '../types/data/items.ts'

/**
 * Whether `itemId` is an item of the project. A new chest or pickup names none
 * yet: whoever would give it then reports `ITEM_MISSING` and gives nothing.
 */
export function isDeclaredItem(items: readonly ItemDefinition[], itemId: string): boolean {
  if (items.some((item) => item.id === itemId)) return true
  Logger.getInstance().warn(`[items] nothing is given: "${itemId}" is not an item of the project`)
  return false
}
