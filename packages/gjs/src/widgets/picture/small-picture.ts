import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { isClear, type Picture, type Size } from '@pixelrpg/drawing'

import { textureOf } from '../cast/drawing-picture.ts'
import { colour as colourFrom, LIGHT_RIM, rect } from './canvas-paint.ts'
import { FAINT_GUIDE } from './pixel-canvas.ts'

const HEIGHT = 32
const LINE_PX = 1
const DOT_PX = 8

/** How a picture is made of tiles. */
export interface TileCount {
  readonly columns: number
  readonly rows: number
}

/** A picture small, on what lies below it. */
export class SmallPicture extends Gtk.Widget {
  private _size: Size = { width: 1, height: 1 }
  private _layers: readonly Gdk.Texture[] = []
  private _guide: Gdk.Texture | null = null
  private _side: number | null = null
  private _marks: readonly string[] = []

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgSmallPicture' }, SmallPicture)
  }

  /** With lines around its tiles, for whoever chooses how many there are. */
  constructor(
    private readonly _tiles?: TileCount,
    params: Partial<Gtk.Widget.ConstructorProps> = {},
  ) {
    super({ halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, ...params })
  }

  /** As large as this at its longest side, instead of as high as a row. */
  setSide(side: number): void {
    if (side === this._side) return
    this._side = side
    this.queue_resize()
  }

  /** A dot in each of these colours above the picture: who else is at it. */
  setMarks(colours: readonly string[]): void {
    if (colours.join() === this._marks.join()) return
    this._marks = colours
    this.queue_draw()
  }

  /** While nothing is drawn the `guide` is there, too pale to be taken for a drawing. */
  setLayers(picture: Picture, below: Picture | null, guide: Picture | null): void {
    this._size = picture
    this._layers = [...(below ? [below] : []), picture].map(textureOf)
    this._guide = guide && isClear(picture) ? textureOf(guide) : null
    this.queue_resize()
    this.queue_draw()
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const { width, height } = this._size
    // Of several sizes the longest side is as long, or a wide one would push the others away.
    const zoom = (this._side ?? HEIGHT) / (this._tiles || this._side ? Math.max(width, height) : height)
    const size = Math.round(zoom * (orientation === Gtk.Orientation.VERTICAL ? height : width))
    return [size, size, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const area = rect(0, 0, this.get_width(), this.get_height())
    if (this._guide) {
      snapshot.push_opacity(FAINT_GUIDE)
      snapshot.append_scaled_texture(this._guide, Gsk.ScalingFilter.NEAREST, area)
      snapshot.pop()
    }
    for (const layer of this._layers) snapshot.append_scaled_texture(layer, Gsk.ScalingFilter.NEAREST, area)
    if (this._tiles) this._drawTiles(snapshot, this._tiles)
    for (const [at, mark] of this._marks.entries()) {
      drawDot(snapshot, mark, this.get_width() - DOT_PX - at * (DOT_PX + 1))
    }
  }

  private _drawTiles(snapshot: Gtk.Snapshot, { columns, rows }: TileCount): void {
    const colour = this.get_color()
    const [width, height] = [this.get_width() - LINE_PX, this.get_height() - LINE_PX]
    for (let at = 0; at <= columns; at++) {
      snapshot.append_color(colour, rect(Math.round((at * width) / columns), 0, LINE_PX, height + LINE_PX))
    }
    for (let at = 0; at <= rows; at++) {
      snapshot.append_color(colour, rect(0, Math.round((at * height) / rows), width + LINE_PX, LINE_PX))
    }
  }
}

/** With a light rim, so that it is seen on every picture. */
function drawDot(snapshot: Gtk.Snapshot, mark: string, x: number): void {
  for (const [colour, rim] of [
    [LIGHT_RIM, 0],
    [colourFrom(mark), 1],
  ] as const) {
    const size = DOT_PX - 2 * rim
    const circle = new Gsk.RoundedRect()
    circle.init_from_rect(rect(x + rim, rim, size, size), size / 2)
    snapshot.push_rounded_clip(circle)
    snapshot.append_color(colour, rect(x + rim, rim, size, size))
    snapshot.pop()
  }
}

GObject.type_ensure(SmallPicture.$gtype)
