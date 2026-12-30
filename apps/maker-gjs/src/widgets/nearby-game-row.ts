import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { signalsOf } from '@pixelrpg/gjs'

import type { DiscoveredService } from '../services/lan-discovery-parse.ts'
import { isPlayed } from '../services/session-discovery-index.ts'

/** A game that somebody shares nearby, on the start page and in the join dialog alike. */
export function buildNearbyGameRow(service: DiscoveredService, onPick: () => void): Adw.ActionRow {
  const row = new Adw.ActionRow({
    // Names a stranger typed. Set before them, or they are read as markup once.
    use_markup: false,
    activatable: true,
  })
  describeNearbyGame(row, service)
  row.add_prefix(new Gtk.Image({ icon_name: 'network-workgroup-symbolic', pixel_size: 22 }))
  row.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic', pixel_size: 12 }))
  signalsOf(row).connect(row, 'activated', onPick)
  return row
}

export function describeNearbyGame(row: Adw.ActionRow, service: DiscoveredService): void {
  row.title = service.txt.project ?? service.name
  const words = isPlayed(service) ? _('%s is playing this game. Play along!') : _('%s is making this game. Join in!')
  row.subtitle = words.replace('%s', () => service.txt.host ?? service.host)
}
