import { gettext as _ } from 'gettext'

import type { NameHolder } from '../services/same-name.ts'

/** Where the old name `before` still stands. */
export function stillCalled(others: readonly NameHolder[], before: string): string {
  const kinds = [...new Set(others.map(({ kind }) => kind))].sort().join(' ')
  const say = (words: string) => words.replace('%s', () => before)
  // Translators: in these four, %s is the old name of a thing that was just renamed.
  if (kinds === 'thing') return say(_('In the Library it is still called “%s”'))
  if (kinds === 'item') return say(_('In the bag it is still called “%s”'))
  if (kinds === 'item thing') return say(_('In the Library and in the bag it is still called “%s”'))
  return say(_('In other places it is still called “%s”'))
}
