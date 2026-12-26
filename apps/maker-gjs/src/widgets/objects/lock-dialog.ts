import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { ActionData } from '@pixelrpg/engine'
import { type ComponentRefOptions, enterPressesBlue, type ItemChoice, itemPickerRow } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

/** Asks which item opens the door `doorId` of the library; `onChosen` gets the list of a gate that wants it. */
export type AskForLock = (
  doorId: string,
  onChosen: (gate: readonly ActionData[]) => void,
  /** The door has no state for "open": its lock remembers that in a flag. */
  remembers: boolean,
) => void

interface LockQuestion {
  readonly items: readonly ItemChoice[]
  readonly freeKey?: string
  readonly pictureSheet?: ComponentRefOptions['pictureSheet']
}

/** The question of a new gate, for a door that is there already. `onLock` gets the item, or '' for a new key. */
export function presentLockDialog(
  parent: Gtk.Widget,
  { items, freeKey = '', pictureSheet }: LockQuestion,
  onLock: (itemId: string) => void,
): Adw.AlertDialog {
  let itemId = freeKey
  const group = new Adw.PreferencesGroup()
  group.add(
    itemPickerRow(
      { items, pictureSheet },
      itemId,
      _('What opens it?'),
      (value) => {
        itemId = value
      },
      _('A new key'),
    ),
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
