import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { addSearch, type Elsewhere, type SearchableGroup, type SearchableRow } from './searchable-choices.ts'

/**
 * The shell of an "add one of these" chooser: a dialog with a heading per
 * group and one row per choice. The row IS the choice, so there is no
 * confirm button. Built imperatively like `reference-picker.ts` — a
 * throwaway form with no state worth keeping between presentations. A long
 * list gets a search field ({@link addSearch}).
 */

const DIALOG_WIDTH = 380
const DIALOG_HEIGHT = 600

export interface Choice {
  readonly label: string
  readonly icon: string
  /** Other words somebody may look for it by. */
  readonly searchWords?: string
  readonly choose: () => void
}

export interface ChoiceDialogOptions {
  readonly title: string
  readonly groups: readonly { readonly title: string; readonly choices: readonly Choice[] }[]
  /** Dimmed rows below the choices, saying why something is not among them: a search shows one only for what it is about. */
  readonly notes?: readonly { readonly text: string; readonly searchWords: string }[]
  /** What somebody may look for here that is somewhere else. */
  readonly elsewhere?: readonly Elsewhere[]
}

/** Present the chooser over `parent`; the returned dialog lets the caller close it early. */
export function presentChoiceDialog(parent: Gtk.Widget, options: ChoiceDialogOptions): Adw.Dialog {
  const dialog = new Adw.Dialog({
    title: options.title,
    contentWidth: DIALOG_WIDTH,
    contentHeight: DIALOG_HEIGHT,
  })

  const page = new Adw.PreferencesPage()
  const groups: SearchableGroup[] = []
  for (const group of options.groups) {
    const prefs = new Adw.PreferencesGroup({ title: group.title })
    const rows: SearchableRow[] = []
    for (const choice of group.choices) {
      const row = new Adw.ActionRow({ title: choice.label, activatable: true })
      row.add_prefix(new Gtk.Image({ iconName: choice.icon, valign: Gtk.Align.CENTER }))
      row.add_suffix(new Gtk.Image({ iconName: 'list-add-symbolic', valign: Gtk.Align.CENTER }))
      signalsOf(row).connect(row, 'activated', () => {
        dialog.close()
        choice.choose()
      })
      prefs.add(row)
      rows.push({ row, text: `${choice.label}\n${choice.searchWords ?? ''}` })
    }
    page.add(prefs)
    groups.push({ widget: prefs, rows })
  }
  if (options.notes?.length) {
    const prefs = new Adw.PreferencesGroup()
    const rows = options.notes.map(({ text, searchWords }) => {
      const row = new Adw.ActionRow({ title: text, sensitive: false })
      prefs.add(row)
      return { row, text: searchWords }
    })
    page.add(prefs)
    groups.push({ widget: prefs, rows })
  }

  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  addSearch(dialog, view, page, groups, parent, options.elsewhere)
  dialog.set_child(view)
  discardWhenClosed(dialog).present(parent)
  return dialog
}
