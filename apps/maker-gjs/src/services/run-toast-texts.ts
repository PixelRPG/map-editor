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

/** Stand-in until the audio system lands: says what would have played. */
export function soundToastText(sound: string): string {
  return _('Sound “%s” would play here — sound is not available yet.').replace('%s', () => sound)
}
