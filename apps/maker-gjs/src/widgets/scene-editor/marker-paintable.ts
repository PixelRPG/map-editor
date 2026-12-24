import Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { MarkerShape } from '@pixelrpg/engine'

/** Larger than any swatch; it is drawn from shapes, so it stays sharp in every size. */
const SIZE = 64

/** The map's sign for a thing without a picture, as a picture for GTK. */
export function markerPaintable(shapes: readonly MarkerShape[]): Gdk.Paintable | null {
  const snapshot = new Gtk.Snapshot()
  snapshot.scale(SIZE / 16, SIZE / 16)
  // Its size is that of what is drawn unless the whole cell counts.
  const cell = new Graphene.Rect()
  cell.init(0, 0, 16, 16)
  snapshot.push_clip(cell)
  for (const { color, points } of shapes) {
    const path = new Gsk.PathBuilder()
    const [[left, top], ...rest] = points
    path.move_to(left, top)
    for (const [x, y] of rest) path.line_to(x, y)
    path.close()
    const rgba = new Gdk.RGBA()
    rgba.parse(color)
    snapshot.append_fill(path.to_path(), Gsk.FillRule.WINDING, rgba)
  }
  snapshot.pop()
  const size = new Graphene.Size()
  size.init(SIZE, SIZE)
  return snapshot.to_paintable(size)
}
