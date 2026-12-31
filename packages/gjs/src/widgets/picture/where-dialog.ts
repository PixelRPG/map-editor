import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import type { GameAround } from './in-game-view.ts'
import { partOf } from './picture-part.ts'
import { WhereView } from './where-view.ts'

/** Which of the places that show a picture change with it. */
export enum Where {
  Everywhere = 'everywhere',
  /** Only the one the person came from. */
  Here = 'here',
}

export interface WhereQuestion {
  readonly picture: Picture
  /** Who wears it, as large; clothes alone are hard to make out. */
  readonly below?: Picture
  readonly ground: GameAround['ground']
  /** Where it is seen, in one line. */
  readonly note: string
}

/** Ask where a picture shall look different. The two answers are two little maps; `null` = nowhere, after all. */
export function askWhere(parent: Gtk.Widget, { picture, below, ground, note }: WhereQuestion): Promise<Where | null> {
  return new Promise((resolve) => {
    let answer: Where | null = null
    const dialog = discardWhenClosed(new Adw.AlertDialog({ heading: _('Where should it look different?'), body: note }))
    const answers = new Gtk.Box({ spacing: 12, homogeneous: true, halign: Gtk.Align.CENTER })
    const layers = [...(below ? [below] : []), picture].map(partOf)
    const add = (where: Where, label: string) => {
      const child = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, marginTop: 6, marginBottom: 6 })
      child.append(new WhereView(layers, ground, where === Where.Everywhere))
      child.append(new Gtk.Label({ label, wrap: true, justify: Gtk.Justification.CENTER }))
      const button = new Gtk.Button({ child })
      signalsOf(button).connect(button, 'clicked', () => {
        answer = where
        dialog.close()
      })
      answers.append(button)
      return button
    }
    // Translators: a picture is changed in all places of the game that show it.
    const everywhere = add(Where.Everywhere, _('Everywhere'))
    // Translators: a picture is changed only in the one place somebody came from.
    add(Where.Here, _('Only here'))
    dialog.set_extra_child(answers)
    dialog.add_response('cancel', _('Cancel'))
    dialog.set_close_response('cancel')
    signalsOf(dialog).connect(dialog, 'closed', () => resolve(answer))
    dialog.set_focus(everywhere)
    dialog.present(parent)
  })
}
