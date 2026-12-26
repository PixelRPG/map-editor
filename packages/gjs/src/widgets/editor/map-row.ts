import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { signalsOf } from '../../utils/discard.ts'

/** A row whose answer is tapped on a map: one way in, whatever is asked. */
export function mapRow(title: string, ask: () => void): Adw.ActionRow {
  const row = new Adw.ActionRow({ title, activatable: true, useMarkup: false, subtitleLines: 0 })
  row.add_suffix(new Gtk.Image({ iconName: 'map-symbolic', cssClasses: ['dim-label'] }))
  signalsOf(row).connect(row, 'activated', ask)
  return row
}
