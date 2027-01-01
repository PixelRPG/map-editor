import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type LocalizedText, localeLabel } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { ProjectField } from '../common/project-field.ts'
import { TextRow } from '../common/text-row.ts'
import { type TextLanguageState, textShown, textWritten } from './text-language.model.ts'

/** A text row plus the ways to keep it in step with the editor's language. */
export interface LocalizedEntryRow {
  row: Adw.EntryRow
  /** Stop following the shared language (the row is being thrown away). */
  dispose: () => void
  /** Store what was typed now. */
  commit: () => void
  /** Show what the text is now, after somebody else wrote it. */
  refresh: () => void
}

/** A line of a talk is a sentence or two, with a handle and up to three buttons beside it on a phone. */
export const ROWS_OF_A_LINE = 3

/**
 * THE row every authored text uses (a single text, a line of a list, a
 * show-text line, an ask prompt or answer). With 2+ project languages a
 * small switch at its end picks the language being written; with one it
 * is a plain entry row, exactly as before. Reshaping or removing the
 * switch happens here and nowhere else.
 * `set` hears finished words, see {@link ProjectField}.
 */
export function localizedEntryRow(options: {
  title: string
  state: TextLanguageState
  /** How many rows a long text may take, see {@link TextRow}. */
  mostRows?: number
  get: () => LocalizedText | undefined
  /** `false` = it could not be stored: the words stay in the row. */
  set: (next: LocalizedText) => unknown
}): LocalizedEntryRow {
  const { state } = options
  const row = new TextRow({ title: options.title })
  if (options.mostRows) row.mostRows = options.mostRows
  let toggle: Gtk.Button | null = null
  let { locale } = state
  // Words belong to the language they were typed in.
  const field = new ProjectField(row, {
    write: (words) => {
      if (options.set(textWritten(options.get(), locale, state.languages, words)) === false) return false
      // An owner may keep what it had, such as a title that must not be empty.
      field.show(textShown(options.get(), locale, state.languages).value)
      return true
    },
  })

  const refresh = () => {
    const shown = textShown(options.get(), state.locale, state.languages)
    if (locale === state.locale) field.show(shown.value)
    else {
      field.commit()
      locale = state.locale
      field.reset(shown.value)
    }
    const delegate = row.get_delegate()
    if (delegate instanceof Gtk.Text) delegate.set_placeholder_text(shown.hint)
    if (toggle) {
      toggle.set_label(state.locale.toUpperCase())
      toggle.set_tooltip_text(
        _('Writing in %s. Click to switch language.').replace('%s', () => localeLabel(state.locale)),
      )
    }
  }

  if (state.multi) {
    toggle = new Gtk.Button({ cssClasses: ['flat', 'caption-heading'], valign: Gtk.Align.CENTER })
    signalsOf(toggle).connect(toggle, 'clicked', () => state.cycle())
    row.add_suffix(toggle)
  }
  refresh()
  return { row, dispose: state.track(refresh), commit: () => field.commit(), refresh }
}
