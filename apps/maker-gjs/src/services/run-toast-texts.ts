import { type ItemDefinition, resolveText } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

/** The declared item's name in the run's language, or `null` for an id the project does not declare. */
export function declaredItemName(
  items: readonly ItemDefinition[] | undefined,
  itemId: string,
  locale: string,
  defaultLocale: string,
): string | null {
  const item = items?.find((i) => i.id === itemId)
  return item ? resolveText(item.name, locale, defaultLocale) : null
}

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
