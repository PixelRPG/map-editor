import type { Command } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import type { ProjectStore } from '../services/project-store.ts'
import { backWords, deletedWords } from './deleted-words.ts'

/** What an undo or redo of `step` did in the Library, which nobody sees on the map; `null` when it did nothing there. */
export function libraryStepWords(
  store: Pick<ProjectStore, 'deletionSteps' | 'recordsOf' | 'findEntity'>,
  which: 'undo' | 'redo',
  step: Command,
): string | null {
  const gone = store.deletionSteps.of(step)
  if (gone) return which === 'undo' ? backWords(gone) : deletedWords(gone)
  const renamed = store
    .recordsOf(step)
    .find(({ list, before, after }) => list === 'entityLibrary' && before.name !== after.name)
  if (renamed?.list !== 'entityLibrary') return null
  const { name } = which === 'undo' ? renamed.before : renamed.after
  // A friend may have given it another one meanwhile, and that one stays.
  if (!name || store.findEntity(renamed.after.id)?.name !== name) return null
  // Translators: after Undo or Redo of a new name for somebody or something; %s is the name that counts now.
  return _('The name is “%s” now').replace('%s', () => name)
}
