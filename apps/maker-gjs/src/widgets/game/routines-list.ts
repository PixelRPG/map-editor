import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import type { RoutineRow } from '../../services/game-routines.model.ts'
import { itemUsageSummary } from './items-list.ts'
import type { KeptRow } from './kept-rows.ts'

/** One routine as a row: its name and in how many places it runs; a tap opens its page. */
export class RoutineListRow implements KeptRow<RoutineRow> {
  readonly widget = new Adw.ActionRow({ useMarkup: false, titleLines: 2, activatable: true })

  constructor(row: RoutineRow, onOpen: () => void) {
    this.widget.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    this.widget.connect('activated', onOpen)
    this.show(row)
  }

  show(row: RoutineRow): void {
    this.widget.set_title(row.name)
    this.widget.set_subtitle(itemUsageSummary(row.usages.length))
  }
}
