import Gtk from '@girs/gtk-4.0'
import { type MapBounds, mapBottom, mapLeft, mapRight, mapTop } from '@pixelrpg/engine'
import type { MapPreview } from '@pixelrpg/gjs'

/** The room the picture has, px. Small enough for the four numbers below it on a phone. */
const WIDTH = 264
const HEIGHT = 104

/**
 * A map with what it gets and what it loses: new room around it in one colour,
 * the part that goes under another one.
 */
export class MapSizePicture {
  readonly widget = new Gtk.Fixed({
    widthRequest: WIDTH,
    heightRequest: HEIGHT,
    halign: Gtk.Align.CENTER,
    overflow: Gtk.Overflow.HIDDEN,
    focusable: true,
  })
  private readonly _room = strip('map-size-new')
  /** Above, below, left and right of what stays. */
  private readonly _cuts = Array.from({ length: 4 }, () => strip('map-size-gone'))

  constructor(
    private readonly _map: MapBounds,
    private readonly _preview: MapPreview,
  ) {
    for (const child of [this._room, _preview, ...this._cuts]) this.widget.put(child, 0, 0)
    this.show(_map)
  }

  show(next: MapBounds): void {
    const now = this._map
    const [left, top] = [Math.min(mapLeft(now), mapLeft(next)), Math.min(mapTop(now), mapTop(next))]
    const [right, bottom] = [Math.max(mapRight(now), mapRight(next)), Math.max(mapBottom(now), mapBottom(next))]
    const scale = Math.min(WIDTH / (right - left), HEIGHT / (bottom - top))
    const [startX, startY] = [(WIDTH - (right - left) * scale) / 2, (HEIGHT - (bottom - top) * scale) / 2]
    const lay = (widget: Gtk.Widget, x: number, y: number, x2: number, y2: number) => {
      widget.set_visible(x2 > x && y2 > y)
      if (!widget.get_visible()) return
      this.widget.move(widget, Math.round(startX + (x - left) * scale), Math.round(startY + (y - top) * scale))
      widget.set_size_request(Math.max(1, Math.round((x2 - x) * scale)), Math.max(1, Math.round((y2 - y) * scale)))
    }
    lay(this._room, mapLeft(next), mapTop(next), mapRight(next), mapBottom(next))
    lay(this._preview, mapLeft(now), mapTop(now), mapRight(now), mapBottom(now))
    const [stayTop, stayBottom] = [Math.max(mapTop(now), mapTop(next)), Math.min(mapBottom(now), mapBottom(next))]
    const [above, below, before, after] = this._cuts
    lay(above, mapLeft(now), mapTop(now), mapRight(now), stayTop)
    lay(below, mapLeft(now), stayBottom, mapRight(now), mapBottom(now))
    lay(before, mapLeft(now), stayTop, mapLeft(next), stayBottom)
    lay(after, mapRight(next), stayTop, mapRight(now), stayBottom)
  }
}

function strip(cssClass: string): Gtk.Widget {
  return new Gtk.Box({ canTarget: false, cssClasses: [cssClass] })
}
