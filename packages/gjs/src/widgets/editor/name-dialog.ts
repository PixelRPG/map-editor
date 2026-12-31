import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { presentWithField } from '../common/present-with-field.ts'

/**
 * Ask for one line over `parent`, usually the name of a new thing: then the blue
 * button says "Create". It stays off while the line is empty and Enter in the
 * entry activates it. `text` is what stands there already. Resolves `null` on
 * cancel. `below` adds what stands under the field.
 */
export function promptName(
  parent: Gtk.Widget,
  words: { heading: string; body: string; placeholder: string; accept?: string; text?: string },
  below?: (entry: Gtk.Entry) => Gtk.Widget,
): Promise<string | null> {
  return new Promise((resolve) => {
    const entry = new Gtk.Entry({ placeholderText: words.placeholder, text: words.text ?? '', activatesDefault: true })
    const dialog = new Adw.AlertDialog({ heading: words.heading, body: words.body })
    if (below) {
      const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
      box.append(entry)
      box.append(below(entry))
      dialog.set_extra_child(box)
    } else dialog.set_extra_child(entry)
    dialog.add_response('cancel', _('Cancel'))
    dialog.add_response('create', words.accept ?? _('Create'))
    dialog.set_response_appearance('create', Adw.ResponseAppearance.SUGGESTED)
    dialog.set_response_enabled('create', !!words.text?.trim())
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
