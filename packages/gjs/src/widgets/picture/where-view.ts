import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import { colour, frame, LIGHT_RIM, rect } from './canvas-paint.ts'
import { drawPart, type PicturePart } from './picture-part.ts'

const CELLS = 3
const CELL_PX = 34
/** The stroke of a pencil over a picture, in tenths of a cell. */
const STROKE: ReadonlyArray<readonly [x: number, y: number]> = [
  [2, 7],
  [3, 6],
  [4, 5],
  [5, 4],
  [6, 3],
  [7, 2],
]
const INK = colour('#d2324f')

/** A little map with one thing nine times: a stroke lies over each that changes. */
export class WhereView extends Gtk.Widget {
  static {
    GObject.registerClass({ GTypeName: 'PixelRpgWhereView' }, WhereView)
  }

  constructor(
    /** All of one size, the lowest first. */
    private readonly _layers: readonly PicturePart[],
    private readonly _ground: PicturePart | null,
    private readonly _isEverywhere: boolean,
  ) {
    super({
      halign: Gtk.Align.CENTER,
      overflow: Gtk.Overflow.HIDDEN,
      accessibleRole: Gtk.AccessibleRole.PRESENTATION,
      cssClasses: ['in-game-view'],
    })
  }

  vfunc_measure(): [number, number, number, number] {
    return [CELLS * CELL_PX, CELLS * CELL_PX, -1, -1]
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
      const [left, top] = [(at % CELLS) * CELL_PX, Math.floor(at / CELLS) * CELL_PX]
      snapshot.save()
      snapshot.translate(new Graphene.Point().init(left, top))
      for (const layer of this._layers) {
        drawPart(snapshot, layer, (CELL_PX - width * zoom) / 2, CELL_PX - height * zoom, zoom)
      }
      if (this._isEverywhere || at === Math.floor((CELLS * CELLS) / 2)) this._drawStroke(snapshot)
      snapshot.restore()
    }
  }

  private _drawStroke(snapshot: Gtk.Snapshot): void {
    const dot = CELL_PX / 6
    const places = STROKE.map(([x, y]) => rect((x * CELL_PX) / 10, (y * CELL_PX) / 10, dot, dot))
    // The light rim first, all of it: it is seen on every picture, and the stroke stays one.
    for (const place of places) frame(snapshot, place.inset_r(-1.5, -1.5), LIGHT_RIM, 1.5)
    for (const place of places) snapshot.append_color(INK, place)
  }
}

GObject.type_ensure(WhereView.$gtype)
