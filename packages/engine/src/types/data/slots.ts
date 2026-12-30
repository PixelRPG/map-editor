/**
 * Where a piece of gear is used: the places a player's "held" list has.
 * The bag is what you own, a slot is what you are using; carrying a
 * sword changes nothing, holding it does.
 *
 * Pinned like `ACTION_TYPES`: a slot id a newer build adds is not in this
 * list, and a record that names it keeps it untouched (see
 * `docs/concepts/save-record.md`).
 */
export const ITEM_SLOTS = ['hand', 'head', 'body', 'charm'] as const
export type SlotId = (typeof ITEM_SLOTS)[number]

export function isSlotId(value: unknown): value is SlotId {
  return typeof value === 'string' && (ITEM_SLOTS as readonly string[]).includes(value)
}
