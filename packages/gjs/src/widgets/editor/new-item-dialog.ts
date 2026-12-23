import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { promptName } from './name-dialog.ts'

/**
 * Ask for a new item's name over `parent`; the kind and the picture are
 * left for Game › Items. Resolves `null` on cancel.
 */
export function promptNewItem(parent: Gtk.Widget): Promise<string | null> {
  return promptName(parent, {
    heading: _('New item'),
    body: _('An item is something the player can pick up. Give it a name.'),
    placeholder: _('Name, like “Red potion”'),
  })
}
