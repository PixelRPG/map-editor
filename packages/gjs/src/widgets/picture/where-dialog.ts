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
  /** Why somebody is asked: who else looks like that. */
  readonly why: string
}

/** A window lower than this has no room for the words below the little maps. */
const LOW_PX = 440

/** Ask whether a picture changes everywhere or in one place. The two answers are two little maps; `null` = nowhere, after all. */
export function askWhere(parent: Gtk.Widget, { picture, below, ground, why }: WhereQuestion): Promise<Where | null> {
  return new Promise((resolve) => {
    let answer: Where | null = null
    const dialog = discardWhenClosed(
      new Adw.AlertDialog({ heading: _('Change it everywhere, or only here?'), body: why }),
    )
    // A phone on its side: the words stand beside the little maps, or the question scrolls away.
    const isLow = ((parent.get_root() as Gtk.Widget | null)?.get_height() ?? LOW_PX) < LOW_PX
    dialog.set_prefer_wide_layout(isLow)
    const answers = new Gtk.Box({ spacing: 12, homogeneous: true, halign: Gtk.Align.CENTER })
    const layers = [...(below ? [below] : []), picture].map(partOf)
    const add = (where: Where, label: string, then: string) => {
      const words = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, valign: Gtk.Align.CENTER })
      const text = { wrap: true, justify: Gtk.Justification.CENTER, maxWidthChars: 14 }
      words.append(new Gtk.Label({ ...text, label }))
      words.append(new Gtk.Label({ ...text, label: then, cssClasses: ['caption'] }))
      const orientation = isLow ? Gtk.Orientation.HORIZONTAL : Gtk.Orientation.VERTICAL
      const child = new Gtk.Box({ orientation, spacing: 6, marginTop: 6, marginBottom: 6 })
      child.append(new WhereView(layers, ground, where === Where.Everywhere))
      child.append(words)
      const button = new Gtk.Button({ child })
      signalsOf(button).connect(button, 'clicked', () => {
        answer = where
        dialog.close()
      })
      answers.append(button)
      return button
    }
    // Translators: a picture is changed in all places of the game that show it.
    const everywhereWord = _('Everywhere')
    // Translators: below "Everywhere", in small letters: what happens to the pictures that look the same.
    const everywhere = add(Where.Everywhere, everywhereWord, _('All of them change'))
    // Translators: a picture is changed only in the one place somebody came from.
    const hereWord = _('Only here')
    // Translators: below "Only here", in small letters: what happens to the other pictures that look the same.
    add(Where.Here, hereWord, _('The others stay the same'))
    dialog.set_extra_child(answers)
    dialog.add_response('cancel', _('Cancel'))
    dialog.set_close_response('cancel')
    signalsOf(dialog).connect(dialog, 'closed', () => resolve(answer))
    dialog.set_focus(everywhere)
    dialog.present(parent)
  })
}
