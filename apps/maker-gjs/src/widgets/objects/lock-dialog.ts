import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { ActionData } from '@pixelrpg/engine'
import { enterPressesBlue, type LockAsk } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { switchFlagOf } from '../../services/openers.ts'
import { type Openers, openerRow } from './opener-row.ts'

/** Asks which item or switch opens the door or gate `doorId` of the library; `onChosen` gets the list of a gate that wants it. */
export type AskForLock = (doorId: string, onChosen: (gate: readonly ActionData[]) => void, ask: LockAsk) => void

interface LockQuestion extends Openers {
  readonly freeKey?: string
  /** It is a gate already, which gets another key or switch. */
  readonly isGate?: boolean
}

/** The question of a new gate, for a door or a gate that is there already. `onLock` gets the item, the switch, or what stands for a new one. */
export function presentLockDialog(
  parent: Gtk.Widget,
  { freeKey = '', isGate = false, ...openers }: LockQuestion,
  onLock: (opener: string) => void,
): Adw.AlertDialog {
  let opener = freeKey
  const words = () => {
    if (switchFlagOf(opener) !== null) return _('Your hero can only go through while the switch is on.')
    return isGate
      ? _('Only a hero who has it can open the gate. The gate keeps it.')
      : _('Only a hero who has it can go through. The door keeps it.')
  }
  const group = new Adw.PreferencesGroup()
  const dialog = enterPressesBlue(
    new Adw.AlertDialog({
      heading: isGate ? _('Something else opens it') : _('Needs a key or a switch'),
      body: words(),
      extraChild: group,
    }),
  )
  const row = openerRow(openers, opener, (value) => {
    opener = value
    dialog.set_body(words())
  })
  group.add(row)
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('lock', isGate ? _('Change') : _('Lock the door'))
  dialog.set_response_appearance('lock', Adw.ResponseAppearance.SUGGESTED)
  dialog.set_default_response('lock')
  dialog.set_close_response('cancel')
  dialog.connect('response', (_dialog: Adw.AlertDialog, response: string) => {
    if (response === 'lock') onLock(opener)
  })
  dialog.present(parent)
  return dialog
}
