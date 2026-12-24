import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import type { DiscoveredService } from '../services/lan-discovery-parse.ts'

/** A game that somebody shares nearby, on the start page and in the join dialog alike. */
export function buildNearbyGameRow(service: DiscoveredService, onPick: () => void): Adw.ActionRow {
  const row = new Adw.ActionRow({
    // Names a stranger typed.
    use_markup: false,
    title: service.txt.project ?? service.name,
    subtitle: `${service.txt.host ?? service.host} · ${service.txt.peers ?? '–'}`,
    activatable: true,
  })
  row.add_prefix(new Gtk.Image({ icon_name: 'network-workgroup-symbolic', pixel_size: 22 }))
  row.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic', pixel_size: 12 }))
  row.connect('activated', onPick)
  return row
}
