import { gettext as _ } from 'gettext'

/** The toast for a picked-up item: its display name when known, else its id. */
export function itemToastText(itemName: string | null, itemId: string, qty: number): string {
  const label = itemName ?? itemId
  // Two sentences, not ngettext: xgettext requires both plural forms to
  // take the same arguments, and "You got “x”." has no count to take.
  if (qty <= 1) return _('You got “%s”.').replace('%s', () => label)
  return _('You got %d × “%s”.')
    .replace('%d', String(qty))
    .replace('%s', () => label)
}

/** The toast for a reward in gold, shown like an item that was got. */
export function goldToastText(amount: number): string {
  return _('You got %d gold.').replace('%d', String(amount))
}

/** A `give-item` or pickup with no item: told to the author in a test run, never to a player of the game. Short, like the others. */
export function itemMissingToastText(): string {
  return _('No item yet. Choose one.')
}

/** The toast for gear that equipped itself on pickup: one short line (the toast is cut off at about 30 characters on a phone), not "You got it" and then another. */
export function itemHeldToastText(itemName: string | null, itemId: string): string {
  return _('Now using “%s”.').replace('%s', () => itemName ?? itemId)
}
