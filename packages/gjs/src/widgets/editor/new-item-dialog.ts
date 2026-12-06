import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

/**
 * Ask for a new item's name over `parent`. Create stays off while the name
 * is empty and Enter in the entry activates it; the kind and the picture
 * are left for Game › Items. Resolves `null` on cancel.
 */
export function promptNewItem(parent: Gtk.Widget): Promise<string | null> {
  return new Promise((resolve) => {
    const entry = new Gtk.Entry({
      placeholderText: _('Name, like “Red potion”'),
      activatesDefault: true,
    })
    const dialog = new Adw.AlertDialog({
      heading: _('New item'),
      body: _('An item is something the player can pick up. Give it a name.'),
      extraChild: entry,
    })
    dialog.add_response('cancel', _('Cancel'))
    dialog.add_response('create', _('Create'))
    dialog.set_response_appearance('create', Adw.ResponseAppearance.SUGGESTED)
    dialog.set_response_enabled('create', false)
    dialog.set_default_response('create')
    dialog.set_close_response('cancel')
    entry.connect('changed', () => dialog.set_response_enabled('create', entry.get_text().trim() !== ''))
    dialog.connect('response', (_d: Adw.AlertDialog, response: string) => {
      const name = entry.get_text().trim()
      resolve(response === 'create' && name ? name : null)
    })
    dialog.present(parent)
    entry.grab_focus()
  })
}
