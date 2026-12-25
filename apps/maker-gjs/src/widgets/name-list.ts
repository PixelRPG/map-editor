import { gettext as _, ngettext } from 'gettext'

/** More than this many names are no longer read, only counted. */
const MOST = 4

/** `names` for a sentence, each in quotation marks: “Beach”, “Cave” and 3 more. */
export function nameList(names: readonly string[]): string {
  const shown = names.length > MOST ? names.slice(0, MOST - 1) : names
  const list = shown.map((name) => _('“%s”').replace('%s', () => name)).join(', ')
  const more = names.length - shown.length
  if (more === 0) return list
  // Translators: %s is a list of names in quotation marks; %d counts the ones that are not named.
  return ngettext('%s and %d more', '%s and %d more', more)
    .replace('%d', String(more))
    .replace('%s', () => list)
}
