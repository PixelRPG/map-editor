import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { HeartsEmpty } from '../../services/game-rules-model.ts'

const CHOICES = [HeartsEmpty.GameOver, HeartsEmpty.GetsUp] as const

/** "When the hearts are empty": what the end of a fight means. The choice stands below the title, where a phone has room for it. */
export function heartsEmptyRow(current: HeartsEmpty, onChoose: (choice: HeartsEmpty) => void): Adw.ComboRow {
  const words: Record<HeartsEmpty, string> = {
    // Translators: goes on from "When the hearts are empty".
    [HeartsEmpty.GameOver]: _('The game is over'),
    // Translators: goes on from "When the hearts are empty".
    [HeartsEmpty.GetsUp]: _('The hero gets up again'),
  }
  const row = new Adw.ComboRow({
    title: _('When the hearts are empty'),
    titleLines: 0,
    subtitleLines: 0,
    useSubtitle: true,
    model: Gtk.StringList.new(CHOICES.map((choice) => words[choice])),
    selected: CHOICES.indexOf(current),
  })
  // The row is made anew on every refresh, so the handler goes with it.
  row.connect('notify::selected', () => {
    const choice = CHOICES[row.get_selected()]
    if (choice !== undefined && choice !== current) onChoose(choice)
  })
  return row
}
