import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { wholeChoices } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

/** "How many can play together": one at a time, or some beside each other at one device. */
export class PlayersRow {
  readonly widget: Adw.ComboRow
  private _current = 1

  constructor(onChoose: (most: number) => void) {
    // The place in the list and one is how many.
    const words = [
      // Translators: goes on from "How many can play together".
      _('One player'),
      // Translators: goes on from "How many can play together". At one device, each with a hero of their own.
      _('Up to two can play together'),
      _('Up to three can play together'),
      _('Up to four can play together'),
    ]
    this.widget = new Adw.ComboRow({
      title: _('How many can play together'),
      titleLines: 0,
      subtitleLines: 0,
      useSubtitle: true,
      model: Gtk.StringList.new(words),
    })
    wholeChoices(this.widget)
    this.widget.connect('notify::selected', () => {
      const most = this.widget.get_selected() + 1
      if (most > words.length || most === this._current) return
      this._current = most
      onChoose(most)
    })
  }

  /** What the project says. */
  show(most: number): void {
    this._current = most
    this.widget.set_selected(most - 1)
  }
}
