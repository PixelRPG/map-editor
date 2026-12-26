import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'

import { MapPreview } from './map-preview.ts'

/** Side of the square a map has in a row, in px. */
export const MAP_PICTURE_PX = 48

/** The map `mapId` as a small picture for a row, or an icon where the project has no such map. */
export function mapPicture(resource: GameProjectResource | null | undefined, mapId: string): Gtk.Widget {
  const bin = new Adw.Bin({
    widthRequest: MAP_PICTURE_PX,
    heightRequest: MAP_PICTURE_PX,
    valign: Gtk.Align.CENTER,
    overflow: Gtk.Overflow.HIDDEN,
  })
  if (resource?.maps.get(mapId)) {
    const preview = new MapPreview()
    bin.child = preview
    void preview.setFromResource(resource, mapId)
  } else bin.child = new Gtk.Image({ iconName: 'map-symbolic', pixelSize: 24 })
  return bin
}
