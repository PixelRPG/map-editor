import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { discardWhenClosed, enterPressesBlue } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { WayOut } from '../services/project-dialogs.ts'

/** What would end the game friends play in from their devices. */
export type EndForFriends = WayOut | 'from-start'

const WORDS: Record<EndForFriends, () => readonly [body: string, keep: string, end: string]> = {
  close: () => [_('If you close now, the game ends for them.'), _('Keep open'), _('Close anyway')],
  'other-game': () => [_('If you open another game now, this one ends for them.'), _('Keep open'), _('Go on anyway')],
  'from-start': () => [
    _('If you play from the start now, it starts again for them too.'),
    _('Not now'),
    _('Play from the start'),
  ],
}

export function buildFriendsQuestion(why: EndForFriends): Adw.AlertDialog {
  const [body, keep, end] = WORDS[why]()
  const dialog = enterPressesBlue(new Adw.AlertDialog({ heading: _('Your friends are still playing'), body }))
  dialog.add_response('keep', keep)
  dialog.add_response('end', end)
  dialog.set_response_appearance('end', Adw.ResponseAppearance.DESTRUCTIVE)
  dialog.set_default_response('keep')
  dialog.set_close_response('keep')
  return dialog
}

/** Resolves with whether the game of the friends may end; closing the question keeps it. */
export function askToEndForFriends(parent: Gtk.Widget, why: EndForFriends): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = buildFriendsQuestion(why)
    dialog.connect('response', (_d: Adw.AlertDialog, answer: string) => resolve(answer === 'end'))
    discardWhenClosed(dialog).present(parent)
  })
}
