import type { ItemDefinition, ItemUsage } from '@pixelrpg/engine'

/** What a successful item edit hands back: the entry it replaced, i.e. the undo step. */
export interface ItemEditResult {
  /** The item as stored now. */
  item: ItemDefinition
  /** The item before, or `null` when it was created (undo = remove it). */
  previous: ItemDefinition | null
}

/** Why a removal was refused, or what to put back to undo it. */
export type ItemRemoveResult =
  | { removed: true; previous: ItemDefinition }
  | { removed: false; reason: 'unknown' }
  | { removed: false; reason: 'in-use'; usage: ItemUsage[] }
