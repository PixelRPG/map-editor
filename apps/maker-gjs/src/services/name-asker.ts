import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { discardWhenClosed, presentWithField, signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { CollabIdentityService } from './collab-identity.service.ts'

type Identity = Pick<CollabIdentityService, 'hasChosenName' | 'suggestedName' | 'displayName'>

/** Asks what to call a person before others see them, the first time they share or join. */
export class NameAsker {
  /** Two ways in at once, a link and a tap, are one question. */
  private asking: Promise<boolean> | null = null

  /** Answers `false` when the person went back. */
  ask(parent: Gtk.Widget, identity: Identity): Promise<boolean> {
    if (identity.hasChosenName) return Promise.resolve(true)
    this.asking ??= this.present(parent, identity).finally(() => {
      this.asking = null
    })
    return this.asking
  }

  private present(parent: Gtk.Widget, identity: Identity): Promise<boolean> {
    const { dialog, row } = buildNameDialog(identity.suggestedName)
    return new Promise((resolve) => {
      dialog.connect('response', (_dialog, response) => {
        if (response === 'ok') identity.displayName = row.get_text()
        resolve(response === 'ok')
      })
      presentWithField(dialog, row, parent)
    })
  }
}

export function buildNameDialog(suggestion: string): { dialog: Adw.AlertDialog; row: Adw.EntryRow } {
  const dialog = discardWhenClosed(
    new Adw.AlertDialog({
      heading: _('What should we call you?'),
      body: _(
        'Others in the game see this name, and people in the same Wi-Fi do while you share. A nickname is enough.',
      ),
    }),
  )
  const row = new Adw.EntryRow({ title: _('Your name'), text: suggestion, activates_default: true })
  const list = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'] })
  list.append(row)
  dialog.set_extra_child(list)
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('ok', _('Continue'))
  dialog.set_close_response('cancel')
  dialog.set_default_response('ok')
  dialog.set_response_appearance('ok', Adw.ResponseAppearance.SUGGESTED)
  signalsOf(row).connect(row, 'changed', () => dialog.set_response_enabled('ok', row.get_text().trim() !== ''))
  return { dialog, row }
}
