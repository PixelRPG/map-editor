import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { presentWithField } from '../common/present-with-field.ts'

/**
 * Ask for the name of a new thing over `parent`. Create stays off while the
 * name is empty and Enter in the entry activates it. Resolves `null` on
 * cancel. `below` adds what stands under the field.
 */
export function promptName(
  parent: Gtk.Widget,
  words: { heading: string; body: string; placeholder: string },
  below?: (entry: Gtk.Entry) => Gtk.Widget,
): Promise<string | null> {
  return new Promise((resolve) => {
    const entry = new Gtk.Entry({ placeholderText: words.placeholder, activatesDefault: true })
    const dialog = new Adw.AlertDialog({ heading: words.heading, body: words.body })
    if (below) {
      const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
      box.append(entry)
      box.append(below(entry))
      dialog.set_extra_child(box)
    } else dialog.set_extra_child(entry)
    dialog.add_response('cancel', _('Cancel'))
    dialog.add_response('create', _('Create'))
    dialog.set_response_appearance('create', Adw.ResponseAppearance.SUGGESTED)
    dialog.set_response_enabled('create', false)
    dialog.set_default_response('create')
    dialog.set_close_response('cancel')
    signalsOf(entry).connect(entry, 'changed', () =>
      dialog.set_response_enabled('create', entry.get_text().trim() !== ''),
    )
    dialog.connect('response', (_d: Adw.AlertDialog, response: string) => {
      const name = entry.get_text().trim()
      resolve(response === 'create' && name ? name : null)
    })
    presentWithField(discardWhenClosed(dialog), entry, parent)
  })
}
