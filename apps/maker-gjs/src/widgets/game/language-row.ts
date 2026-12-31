import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import type { LanguageRow } from '../../services/game-checkup.ts'
import type { KeptRow } from './kept-rows.ts'
import { missingWords } from './texts-page.ts'

/** One language of the game: how much is still to be written; a tap opens its texts. */
export class LanguageListRow implements KeptRow<LanguageRow> {
  readonly widget = new Adw.ActionRow({ useMarkup: false, activatable: true })

  constructor(language: LanguageRow, onOpen: () => void) {
    this.widget.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
    this.widget.connect('activated', onOpen)
    this.show(language)
  }

  show(language: LanguageRow): void {
    this.widget.set_title(language.label)
    const missing = missingWords(language.missing)
    if (!language.isDefault) this.widget.set_subtitle(missing)
    else this.widget.set_subtitle(language.missing > 0 ? `${_('Default')} · ${missing}` : _('Default'))
  }
}
