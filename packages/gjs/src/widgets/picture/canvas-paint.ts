import Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import type Gtk from '@girs/gtk-4.0'

export function colour(text: string): Gdk.RGBA {
  const rgba = new Gdk.RGBA()
  rgba.parse(text)
  return rgba
}

export function rect(x: number, y: number, width: number, height: number): Graphene.Rect {
  return new Graphene.Rect().init(x, y, width, height)
}

export function frame(snapshot: Gtk.Snapshot, at: Graphene.Rect, line: Gdk.RGBA, width: number): void {
  const outline = new Gsk.RoundedRect()
  outline.init_from_rect(at, 0)
  snapshot.append_border(outline, [width, width, width, width], [line, line, line, line])
}

/** A round frame `thick` px wide; as wide as its radius it is a dot. */
export function ring(
  snapshot: Gtk.Snapshot,
  x: number,
  y: number,
  radius: number,
  thick: number,
  line: Gdk.RGBA,
): void {
  const outline = new Gsk.RoundedRect().init_from_rect(rect(x - radius, y - radius, 2 * radius, 2 * radius), radius)
  snapshot.append_border(outline, Array(4).fill(thick), Array(4).fill(line))
}

/** Light dashes on a dark line around `at`: something that can be taken away again, and no line of the picture. */
export function dashes(snapshot: Gtk.Snapshot, at: Graphene.Rect): void {
  const line = new Gsk.PathBuilder()
  line.add_rect(at)
  const path = line.to_path()
  snapshot.append_stroke(path, new Gsk.Stroke(4), DARK_RIM)
  const light = new Gsk.Stroke(2)
  light.set_dash([6, 4])
  snapshot.append_stroke(path, light, LIGHT_RIM)
}

/** Light within dark is seen on every colour. */
export const DARK_RIM = colour('rgba(0,0,0,0.75)')
export const LIGHT_RIM = colour('#ffffff')
