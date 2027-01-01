import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { TileOfPicture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'
import { onArrows } from '../../utils/row-keys.ts'
import { colour, DARK_RIM, dashes, frame, LIGHT_RIM, rect } from '../picture/canvas-paint.ts'
import { drawPart, type PicturePart, partOf } from '../picture/picture-part.ts'
import type { DrawnPull } from './pulled-drawing.ts'

const AGAIN = colour('rgba(53,132,228,0.3)')
const DOOR = colour('#e66100')
const BETWEEN = colour('rgba(0,0,0,0.25)')
const PAPER = [colour('#fafafa'), colour('#e4e4e4')] as const
const CHECK = 8

interface DoorSignals extends Gtk.Widget.SignalSignatures {
  'tile-tapped': (x: number, y: number) => void
}

/** The drawing itself: what comes again is blue, and the door has a frame. A tap on a tile says that it is there. */
export class DoorPicture extends Gtk.Widget {
  private _shown: DrawnPull | null = null
  private _part: PicturePart | null = null
  private _zoom = 3
  /** The tile the keys are at. */
  private _at: TileOfPicture = { x: 0, y: 0 }

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgDoorPicture',
        Signals: { 'tile-tapped': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] } },
      },
      DoorPicture,
    )
  }

  declare connect: GObject.SignalMethods<this, DoorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, DoorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, DoorSignals>['emit']

  constructor() {
    super({
      focusable: true,
      halign: Gtk.Align.START,
      valign: Gtk.Align.START,
      accessibleRole: Gtk.AccessibleRole.GROUP,
    })
    const signals = signalsOf(this)
    const click = new Gtk.GestureClick()
    signals.connect(click, 'released', (_click: Gtk.GestureClick, _presses: number, x: number, y: number) =>
      this.tapAt(x, y),
    )
    this.add_controller(click)
    onArrows(this, 0, (dx, dy) => this._go(dx, dy))
    const keys = new Gtk.EventControllerKey()
    signals.connect(keys, 'key-pressed', (_keys: Gtk.EventControllerKey, key: number) => {
      if (![Gdk.KEY_space, Gdk.KEY_Return, Gdk.KEY_KP_Enter].includes(key)) return false
      this.emit('tile-tapped', this._at.x, this._at.y)
      return true
    })
    this.add_controller(keys)
    signals.connect(this, 'notify::has-focus', () => this.queue_draw())
  }

  /** How many px a dot is large. */
  set zoom(zoom: number) {
    if (this._zoom === zoom) return
    this._zoom = zoom
    this.queue_resize()
  }

  setPull(shown: DrawnPull): void {
    const before = this._shown
    this._shown = shown
    this._part = partOf(shown.picture)
    if (shown.door && (shown.door.x !== before?.door?.x || shown.door.y !== before?.door?.y)) this._at = shown.door
    this._say()
    this.queue_resize()
    this.queue_draw()
  }

  tapAt(x: number, y: number): void {
    const tile = this._tile
    const at = { x: Math.floor(x / tile.width), y: Math.floor(y / tile.height) }
    const { columns, rows } = this._shown ?? { columns: [], rows: [] }
    if (at.x < 0 || at.y < 0 || at.x >= columns.length || at.y >= rows.length) return
    this._at = at
    this.emit('tile-tapped', at.x, at.y)
  }

  private _go(dx: number, dy: number): boolean {
    const { columns, rows } = this._shown ?? { columns: [], rows: [] }
    const [x, y] = [this._at.x + dx, this._at.y + dy]
    // At the edge the key goes on, to the handles.
    if (x < 0 || y < 0 || x >= columns.length || y >= rows.length) return false
    this._at = { x, y }
    this._say()
    this.queue_draw()
    return true
  }

  /** Which tile the keys are at, and whether the door is there. */
  private _say(): void {
    const { door } = this._shown ?? {}
    const isDoor = door?.x === this._at.x && door.y === this._at.y
    const words = isDoor
      ? // Translators: said of a tile of a drawing; %1$s is its column and %2$s its row.
        _('The door, column %1$s, row %2$s')
      : // Translators: said of a tile of a drawing; %1$s is its column and %2$s its row.
        _('Where is the door? Column %1$s, row %2$s')
    this.update_property([Gtk.AccessibleProperty.LABEL], [fillPlaceholders(words, this._at.x + 1, this._at.y + 1)])
  }

  private get _tile() {
    const { picture, columns, rows } = this._shown ?? { picture: { width: 1, height: 1 }, columns: [0], rows: [0] }
    return {
      width: (picture.width / columns.length) * this._zoom,
      height: (picture.height / rows.length) * this._zoom,
    }
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const { width = 0, height = 0 } = this._part?.area ?? {}
    const size = Math.round((orientation === Gtk.Orientation.HORIZONTAL ? width : height) * this._zoom)
    return [size, size, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const [shown, part] = [this._shown, this._part]
    if (!shown || !part) return
    const [width, height] = [part.area.width * this._zoom, part.area.height * this._zoom]
    snapshot.append_color(PAPER[0], rect(0, 0, width, height))
    snapshot.push_repeat(rect(0, 0, width, height), rect(0, 0, 2 * CHECK, 2 * CHECK))
    snapshot.append_color(PAPER[1], rect(0, 0, CHECK, CHECK))
    snapshot.append_color(PAPER[1], rect(CHECK, CHECK, CHECK, CHECK))
    snapshot.pop()
    drawPart(snapshot, part, 0, 0, this._zoom)
    const tile = this._tile
    shown.columns.forEach(({ comesAgain }, x) => {
      if (comesAgain) snapshot.append_color(AGAIN, rect(x * tile.width, 0, tile.width, height))
      if (x > 0) snapshot.append_color(BETWEEN, rect(Math.round(x * tile.width), 0, 1, height))
    })
    shown.rows.forEach(({ comesAgain }, y) => {
      if (comesAgain) snapshot.append_color(AGAIN, rect(0, y * tile.height, width, tile.height))
      if (y > 0) snapshot.append_color(BETWEEN, rect(0, Math.round(y * tile.height), width, 1))
    })
    const around = ({ x, y }: TileOfPicture, inset: number) =>
      rect(x * tile.width + inset, y * tile.height + inset, tile.width - 2 * inset, tile.height - 2 * inset)
    if (shown.door) {
      frame(snapshot, around(shown.door, 0), DARK_RIM, 1)
      frame(snapshot, around(shown.door, 1), DOOR, 3)
      frame(snapshot, around(shown.door, 4), LIGHT_RIM, 1)
    }
    if (this.has_visible_focus()) dashes(snapshot, around(this._at, 7))
  }
}

GObject.type_ensure(DoorPicture.$gtype)
