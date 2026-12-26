import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { ActionData } from '@pixelrpg/engine'
import { comboRow, enterPressesBlue, type ItemChoice } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

/** Asks which item opens the door `doorId` of the library; `onChosen` gets the list of a gate that wants it. */
export type AskForLock = (
  doorId: string,
  onChosen: (gate: readonly ActionData[]) => void,
  /** The door has no state for "open": its lock remembers that in a flag. */
  remembers: boolean,
) => void

/** The question of a new gate, for a door that is there already. `onLock` gets the item, or '' for a new key. */
export function presentLockDialog(
  parent: Gtk.Widget,
  { items, freeKey = '' }: { readonly items: readonly ItemChoice[]; readonly freeKey?: string },
  onLock: (itemId: string) => void,
): Adw.AlertDialog {
  let itemId = freeKey
  const group = new Adw.PreferencesGroup()
  group.add(
    comboRow(_('What opens it?'), [{ value: '', label: _('A new key') }, ...items], itemId, (value) => {
      itemId = value
    }),
  )
  const dialog = enterPressesBlue(
    new Adw.AlertDialog({
      heading: _('Needs a key or a ticket'),
      body: _('Only a hero who has it can go through. The door keeps it.'),
      extraChild: group,
    }),
  )
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('lock', _('Lock the door'))
  dialog.set_response_appearance('lock', Adw.ResponseAppearance.SUGGESTED)
  dialog.set_default_response('lock')
  dialog.set_close_response('cancel')
  dialog.connect('response', (_dialog: Adw.AlertDialog, response: string) => {
    if (response === 'lock') onLock(itemId)
  })
  dialog.present(parent)
  return dialog
}
