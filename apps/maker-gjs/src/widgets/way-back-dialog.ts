import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { discardWhenClosed } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { WayBack } from '../services/way-back.ts'
import type { WayBackAnswer } from '../services/way-back-controller.ts'

/** Asks whether a game that was built together goes on with the friend or without. */
export function buildWayBackDialog({ who }: Pick<WayBack, 'who'>, isShared: boolean): Adw.AlertDialog {
  const friend = who ?? _('Somebody')
  const name = (text: string) => text.replace('%s', () => friend)
  const dialog = discardWhenClosed(
    new Adw.AlertDialog({
      heading: name(_('Build with %s again?')),
      body: [
        name(isShared ? _('Right now %s is sharing this game.') : _('You built this game together with %s.')),
        name(_('If you go on alone, %s does not see what you change.')),
      ].join(' '),
    }),
  )
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('alone', _('Go on alone'))
  dialog.add_response('back', name(_('Back to %s')))
  dialog.set_close_response('cancel')
  dialog.set_default_response('back')
  dialog.set_response_appearance('back', Adw.ResponseAppearance.SUGGESTED)
  return dialog
}

/** The quiet line for a guest who is out of the game. */
export function notConnected({ who }: Pick<WayBack, 'who'>): string {
  // Translators: %s is the friend whose game it is.
  return _('Not connected to %s').replace('%s', () => who ?? _('Somebody'))
}

export function askWayBack(parent: Gtk.Widget, back: Pick<WayBack, 'who'>, isShared: boolean): Promise<WayBackAnswer> {
  const dialog = buildWayBackDialog(back, isShared)
  return new Promise((resolve) => {
    dialog.connect('response', (_dialog, response) =>
      resolve(response === 'back' || response === 'alone' ? response : null),
    )
    dialog.present(parent)
  })
}
