import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import { rect } from './canvas-paint.ts'
import { drawPart, type PicturePart } from './picture-part.ts'

const CELLS = 3
const CELL_PX = 32
/** Between two of them, or nine tiles look like one. */
const GAP_PX = 2
const SIZE_PX = CELLS * CELL_PX + (CELLS - 1) * GAP_PX
/** What changes is all in shades of one colour. A stroke over it would look as if it was crossed out. */
const NEW_COLOUR = [0.95, 0.25, 0.7] as const
/** How bright an eye finds red, green and blue. */
const BRIGHTNESS = [0.3, 0.59, 0.11] as const
const recolour = new Graphene.Matrix().init_from_float([
  ...BRIGHTNESS.flatMap((share) => [...NEW_COLOUR.map((part) => part * share), 0]),
  ...[0, 0, 0, 1],
])
/** Dark pictures get a colour as well. */
const shine = new Graphene.Vec4().init(...(NEW_COLOUR.map((part) => part * 0.3) as [number, number, number]), 0)

/** A little map with one thing nine times: each that changes has another colour. */
export class WhereView extends Gtk.Widget {
  static {
    GObject.registerClass({ GTypeName: 'PixelRpgWhereView' }, WhereView)
  }

  constructor(
    /** All of one size, the lowest first. The highest is the one that changes. */
    private readonly _layers: readonly PicturePart[],
    private readonly _ground: PicturePart | null,
    private readonly _isEverywhere: boolean,
  ) {
    super({
      halign: Gtk.Align.CENTER,
      valign: Gtk.Align.CENTER,
      overflow: Gtk.Overflow.HIDDEN,
      accessibleRole: Gtk.AccessibleRole.PRESENTATION,
      cssClasses: ['in-game-view'],
    })
  }

  vfunc_measure(): [number, number, number, number] {
    return [SIZE_PX, SIZE_PX, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    if (this._ground) {
      snapshot.push_repeat(rect(0, 0, this.get_width(), this.get_height()), rect(0, 0, CELL_PX, CELL_PX))
      drawPart(snapshot, this._ground, 0, 0, CELL_PX / this._ground.area.width)
      snapshot.pop()
    }
    const { width, height } = this._layers[0].area
    const zoom = CELL_PX / Math.max(width, height)
    for (let at = 0; at < CELLS * CELLS; at++) {
      const [left, top] = [at % CELLS, Math.floor(at / CELLS)].map((n) => n * (CELL_PX + GAP_PX))
      snapshot.save()
      snapshot.translate(new Graphene.Point().init(left, top))
      const changes = this._isEverywhere || at === Math.floor((CELLS * CELLS) / 2)
      this._layers.forEach((layer, i) => {
        const isNew = changes && i === this._layers.length - 1
        if (isNew) snapshot.push_color_matrix(recolour, shine)
        drawPart(snapshot, layer, (CELL_PX - width * zoom) / 2, CELL_PX - height * zoom, zoom)
        if (isNew) snapshot.pop()
      })
      snapshot.restore()
    }
  }
}

GObject.type_ensure(WhereView.$gtype)
