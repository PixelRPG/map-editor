// Pure model behind the item picker: how a choice is read. GTK-free (and gettext-free) so it can be specced;
// the caller owns every translated string.

import type { SpriteRef } from '@pixelrpg/engine'

/** One item as the picker lists it: the stored id, the name shown and what it looks like. */
export interface ItemChoice {
  value: string
  label: string
  picture?: SpriteRef
  /** It opens something and stays in the bag. */
  isKey?: boolean
  /** It is held in the hand. */
  isWeapon?: boolean
}

/** An item's name for display; an id the project lost reads `missing`, never the raw id. */
export function itemDisplayName(items: readonly ItemChoice[], id: string, missing: string): string {
  return items.find((i) => i.value === id)?.label ?? missing
}

/** The items a new one can be the same as: a weapon is none that only has its name. */
export function itemsLike(items: readonly ItemChoice[], isWeapon: boolean): readonly ItemChoice[] {
  return isWeapon ? items.filter((item) => item.isWeapon) : items
}

/** The name typed into the "New…" dialog, trimmed; `null` when it is empty or already an item's name. */
export function cleanNewItemName(typed: string, items: readonly ItemChoice[]): string | null {
  const name = typed.trim()
  if (!name) return null
  const lower = name.toLowerCase()
  if (items.some((i) => i.label.toLowerCase() === lower)) return null
  return name
}

/** The id of the item already named `typed` (case-blind), so "New…" reuses it instead of duplicating. */
export function existingItemId(typed: string, items: readonly ItemChoice[]): string | null {
  const lower = typed.trim().toLowerCase()
  if (!lower) return null
  return items.find((i) => i.label.toLowerCase() === lower)?.value ?? null
}
