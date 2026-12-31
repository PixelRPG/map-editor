import Graphene from '@girs/graphene-1.0'
import type Gtk from '@girs/gtk-4.0'

/** Where a point of `from` lies in `to`; `null` when they are not in one window. */
export function pointIn(
  from: Gtk.Widget,
  to: Gtk.Widget,
  { x, y }: { readonly x: number; readonly y: number },
): { x: number; y: number } | null {
  const [isThere, point] = from.compute_point(to, new Graphene.Point({ x, y }))
  return isThere ? { x: point.x, y: point.y } : null
}
