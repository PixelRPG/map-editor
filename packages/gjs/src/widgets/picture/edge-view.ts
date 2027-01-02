import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import { drawGround, drawPart, type PicturePart, partOf } from './picture-part.ts'

/** So many tiles of the ground below are seen across and down, half a one on each side of the patch. */
const TILES = 3
/** Three of them stand side by side on a phone, and a tile of 16 px has whole pixels in it. */
const SIZE_PX = 96

/** A patch of a ground with its edge, on the ground of the game. */
export class EdgeView extends Gtk.Widget {
  private readonly _patch: PicturePart

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgEdgeView' }, EdgeView)
  }

  constructor(
    /** Two tiles wide and high. */
    patch: Picture,
    private readonly _ground: PicturePart | null,
  ) {
    super({
      halign: Gtk.Align.CENTER,
      overflow: Gtk.Overflow.HIDDEN,
      accessibleRole: Gtk.AccessibleRole.PRESENTATION,
      cssClasses: ['in-game-view'],
    })
    this._patch = partOf(patch)
  }

  vfunc_measure(): [number, number, number, number] {
    return [SIZE_PX, SIZE_PX, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const [width, height] = [this.get_width(), this.get_height()]
    const { area } = this._patch
    const fit = SIZE_PX / ((Math.max(area.width, area.height) / 2) * TILES)
    const zoom = fit >= 1 ? Math.floor(fit) : fit
    if (this._ground) drawGround(snapshot, this._ground, { tile: (area.width / 2) * zoom, width, height })
    const [left, top] = [(width - area.width * zoom) / 2, (height - area.height * zoom) / 2].map(Math.round)
    drawPart(snapshot, this._patch, left, top, zoom)
  }
}

GObject.type_ensure(EdgeView.$gtype)
