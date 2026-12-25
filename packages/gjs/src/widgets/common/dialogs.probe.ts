/** The widget half of `dialogs.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'

import { NewCharacterDialog } from '../cast/new-character-dialog.ts'
import { promptNewFlag } from '../editor/new-flag-dialog.ts'
import { promptName } from '../editor/name-dialog.ts'
import { promptRename } from './dialogs.ts'
import { presentWithField } from './present-with-field.ts'

/** Every small dialog that asks for a name, as a person finds it: what they would type into, and what is marked there. */
export function nameDialogs() {
  Adw.init()
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: 400, defaultHeight: 400 })
  window.present()
  const words = { heading: 'New item', body: 'Name it.', placeholder: 'Name' }
  const asks: Record<string, () => Promise<unknown>> = {
    rename: () => promptRename(window, { heading: 'Rename map', current: 'Hall' }),
    name: () => promptName(window, words),
    flag: () => promptNewFlag(window),
    character: async () => {
      const dialog = new NewCharacterDialog()
      presentWithField(dialog, dialog.nameField, window)
    },
  }
  const found = Object.entries(asks).map(([name, ask]) => {
    void ask()
    const dialog = window.get_visible_dialog() as Adw.Dialog
    const text = dialog.get_focus() as Gtk.Text | null
    const [isMarked, from, to] = text?.get_selection_bounds() ?? [false, 0, 0]
    const marked = isMarked ? text?.get_text().slice(from, to) : ''
    dialog.force_close()
    return [name, text?.get_css_name(), marked]
  })
  window.destroy()
  return found
}
