import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { wholeChoices } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { HeartsEmpty } from '../../services/game-rules-model.ts'

const CHOICES = [HeartsEmpty.GameOver, HeartsEmpty.GetsUp] as const

/** "When the hearts are empty": what the end of a fight means. The choice stands below the title, where a phone has room for it. */
export class HeartsEmptyRow {
  readonly widget: Adw.ComboRow
  private _current = HeartsEmpty.GameOver

  constructor(onChoose: (choice: HeartsEmpty) => void) {
    const words: Record<HeartsEmpty, string> = {
      // Translators: goes on from "When the hearts are empty".
      [HeartsEmpty.GameOver]: _('The game is over'),
      // Translators: goes on from "When the hearts are empty".
      [HeartsEmpty.GetsUp]: _('The hero gets up again'),
    }
    this.widget = new Adw.ComboRow({
      title: _('When the hearts are empty'),
      titleLines: 0,
      subtitleLines: 0,
      useSubtitle: true,
      sensitive: false,
      model: Gtk.StringList.new(CHOICES.map((choice) => words[choice])),
      selected: CHOICES.indexOf(this._current),
    })
    wholeChoices(this.widget)
    this.widget.connect('notify::selected', () => {
      const choice = CHOICES[this.widget.get_selected()]
      if (choice === undefined || choice === this._current) return
      this._current = choice
      onChoose(choice)
    })
  }

  /** What the project says; `null` = nobody fights. The row stays then, greyed: rows that come and go move all below them. */
  show(current: HeartsEmpty | null): void {
    this.widget.set_sensitive(current !== null)
    if (current === null) return
    this._current = current
    this.widget.set_selected(CHOICES.indexOf(current))
  }
}
