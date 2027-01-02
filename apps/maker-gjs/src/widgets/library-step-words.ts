import { type Command, resolveText } from '@pixelrpg/engine'
import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'
import { gettext as _, ngettext } from 'gettext'

import type { ProjectStore } from '../services/project-store.ts'
import { mapNameIn, type StayedMap } from '../services/step-maps.ts'
import type { Stayed } from '../services/step-records.ts'
import { backWords, deletedWords } from './deleted-words.ts'

/** What an undo or redo of `step` did in the Library, which nobody sees on the map; `null` when it did nothing there. */
export function libraryStepWords(
  store: Pick<ProjectStore, 'deletionSteps' | 'steps' | 'findEntity'>,
  which: 'undo' | 'redo',
  step: Command,
): string | null {
  const gone = store.deletionSteps.of(step)
  if (gone) return which === 'undo' ? backWords(gone) : deletedWords(gone)
  const stayed = which === 'undo' ? stayedWords(store.steps.stayedWith(step)) : null
  if (stayed) return stayed
  for (const { list, id, before, after } of store.steps.recordsOf(step)) {
    if (list !== 'entityLibrary' || !before || !after || before.name === after.name) continue
    const { name } = which === 'undo' ? before : after
    // A friend may have given it another one meanwhile, and that one stays.
    if (!name || store.findEntity(id)?.name !== name) return null
    // Translators: after Undo or Redo of a new name for somebody or something; %s is the name that counts now.
    return _('The name is “%s” now').replace('%s', () => name)
  }
  return null
}

/**
 * Who or what came with a step and is still there after its Undo, and why; `null` where all of it went. What only the
 * others need is not worth a word.
 */
export function stayedWords(all: readonly (Stayed | StayedMap)[]): string | null {
  const stayed = all.filter(({ why }) => why !== 'need')
  const [first] = stayed
  if (!first) return null
  if (stayed.length > 1)
    return ngettext(
      'Undone, but %d new one stays: still used, or changed since.',
      'Undone, but %d new ones stay: still used, or changed since.',
      stayed.length,
    ).replace('%d', String(stayed.length))
  const words =
    first.why === 'used'
      ? // Translators: after Undo; %s is somebody, a thing, an item, a task or a map that was new with the step.
        _('Undone, but “%s” stays: still used in another place.')
      : // Translators: after Undo; %s is somebody, a thing, an item, a task or a map that was new with the step.
        _('Undone, but “%s” stays: changed since then.')
  return fillPlaceholders(words, nameOf(first.entry))
}

function nameOf(entry: (Stayed | StayedMap)['entry']): string {
  const locale = uiLocale()
  if ('path' in entry) return mapNameIn(entry, locale)
  return resolveText('title' in entry ? entry.title : entry.name, locale, locale) || entry.id
}
