// Pure model behind the item picker: the list an item choice offers, and
// how a choice is read. GTK-free (and gettext-free) so it can be specced;
// the caller owns every translated string.

import type { SpriteRef } from '@pixelrpg/engine'

/** One item as the picker lists it: the stored id, the name shown and what it looks like. */
export interface ItemChoice {
  value: string
  label: string
  picture?: SpriteRef
}

/** The list entry that means "make a new item" — never a real id (ids match `^[a-z0-9]`). */
export const NEW_ITEM_VALUE = '+new'

export interface ItemPickerLabels {
  /** Shown for an empty choice. */
  none: string
  /** The "New…" entry. */
  create: string
  /** Shown for an id the project no longer has: the id itself would mean nothing to a child. */
  missing: string
}

/**
 * The rows of an item picker, in order: the empty choice, the project's
 * items by name, a stored id the project lost (so the row still shows
 * what the action holds instead of silently picking the first item), and
 * "New…" last.
 */
export function itemPickerOptions(
  items: readonly ItemChoice[],
  current: string,
  labels: ItemPickerLabels,
): ItemChoice[] {
  const rows: ItemChoice[] = [{ value: '', label: labels.none }, ...items]
  if (current && !items.some((i) => i.value === current)) rows.push({ value: current, label: labels.missing })
  rows.push({ value: NEW_ITEM_VALUE, label: labels.create })
  return rows
}

/** An item's name for display; an id the project lost reads `missing`, never the raw id. */
export function itemDisplayName(items: readonly ItemChoice[], id: string, missing: string): string {
  return items.find((i) => i.value === id)?.label ?? missing
}

/** Whether a picked value is the "New…" entry. */
export function isNewItemChoice(value: string): boolean {
  return value === NEW_ITEM_VALUE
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
