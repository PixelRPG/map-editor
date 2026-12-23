import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import type { RoutineRow } from '../../services/game-routines.model.ts'
import { itemUsageSummary } from './items-list.ts'

/** One routine as a row: its name and in how many places it runs; a tap opens its page. */
export function buildRoutineRow(row: RoutineRow, onOpen: () => void): Adw.ActionRow {
  const widget = new Adw.ActionRow({
    title: row.name,
    subtitle: itemUsageSummary(row.usages.length),
    useMarkup: false,
    titleLines: 2,
    activatable: true,
  })
  widget.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
  widget.connect('activated', onOpen)
  return widget
}
