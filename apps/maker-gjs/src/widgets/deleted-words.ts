import { gettext as _ } from 'gettext'

import { deletedEntityLabel, type EntityDeletion } from '../services/entity-deletion.ts'

/** What is said after a delete in the Library. */
export function deletedWords(gone: readonly EntityDeletion[]): string {
  if (gone.length === 1) return _('Deleted “%s”').replace('%s', () => deletedEntityLabel(gone[0]))
  // Translators: things or people chosen in a list; %d is always more than one.
  return _('Deleted %d').replace('%d', String(gone.length))
}

/** What is said once that was taken back. */
export function backWords(gone: readonly EntityDeletion[]): string {
  if (gone.length === 1) return _('“%s” is back').replace('%s', () => deletedEntityLabel(gone[0]))
  // Translators: things or people that were deleted; %d is always more than one.
  return _('%d are back').replace('%d', String(gone.length))
}
