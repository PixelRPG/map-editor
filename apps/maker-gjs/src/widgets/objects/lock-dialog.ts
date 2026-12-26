import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { ActionData } from '@pixelrpg/engine'
import { enterPressesBlue } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { switchFlagOf } from '../../services/openers.ts'
import { type Openers, openerRow } from './opener-row.ts'

/** Asks which item or switch opens the door `doorId` of the library; `onChosen` gets the list of a gate that wants it. */
export type AskForLock = (
  doorId: string,
  onChosen: (gate: readonly ActionData[]) => void,
  /** The door has no state for "open": its lock remembers that in a flag. */
  remembers: boolean,
) => void

interface LockQuestion extends Openers {
  readonly freeKey?: string
}

/** The question of a new gate, for a door that is there already. `onLock` gets the item, the switch, or what stands for a new one. */
export function presentLockDialog(
  parent: Gtk.Widget,
  { freeKey = '', ...openers }: LockQuestion,
  onLock: (opener: string) => void,
): Adw.AlertDialog {
  let opener = freeKey
  const words = () =>
    switchFlagOf(opener) === null
      ? _('Only a hero who has it can go through. The door keeps it.')
      : _('Your hero can only go through while the switch is on.')
  const group = new Adw.PreferencesGroup()
  const dialog = enterPressesBlue(
    new Adw.AlertDialog({ heading: _('Needs a key or a switch'), body: words(), extraChild: group }),
  )
  const row = openerRow(openers, opener, (value) => {
    opener = value
    dialog.set_body(words())
  })
  group.add(row)
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('lock', _('Lock the door'))
  dialog.set_response_appearance('lock', Adw.ResponseAppearance.SUGGESTED)
  dialog.set_default_response('lock')
  dialog.set_close_response('cancel')
  dialog.connect('response', (_dialog: Adw.AlertDialog, response: string) => {
    if (response === 'lock') onLock(opener)
  })
  dialog.present(parent)
  return dialog
}
