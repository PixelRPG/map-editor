import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { Facing, FigurePoints, Point, SetPoint, SheetPoint } from '@pixelrpg/engine'

import { signalsOf } from '../../utils/discard.ts'
import { onArrows } from '../../utils/row-keys.ts'
import { type PictureSize, placeAt } from './figure-points.model.ts'

/** Three of them stand side by side on a phone. */
const WIDTH = 96
const [LOWEST, HIGHEST] = [64, 144]
const RADIUS = 7
/** A press that moves less is a tap. */
const TAP_PX = 4

/** One side of a figure as it is drawn, and where the game takes its hand and head to be. */
export interface PointedSide extends PictureSize {
  readonly facing: Facing
  /** Turned round where it is drawn so. */
  readonly picture: Gdk.Paintable
  readonly guess: Pick<FigurePoints, SetPoint>
}

export interface PointCanvasSignals extends Gtk.Widget.SignalSignatures {
  /** Somebody put the dot somewhere else; it is at `place` now. */
  moved: () => void
}

/**
 * One side of a figure, large, with a dot one drags. It is moved from wherever the finger is, so the
 * finger does not lie on what one looks at; a tap puts it there, and the arrows move it by a pixel.
 */
export class PointCanvas extends Gtk.Widget {
  private _which: SetPoint = 'hand'
  private _at: Point
  /** Where the dot was when the press began. */
  private _from: Point | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgPointCanvas', Signals: { moved: {} } }, PointCanvas)
  }

  declare connect: GObject.SignalMethods<this, PointCanvasSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PointCanvasSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PointCanvasSignals>['emit']

  constructor(readonly side: PointedSide) {
    const height = Math.round(Math.max(LOWEST, Math.min(HIGHEST, (WIDTH * side.height) / side.width)))
    super({
      widthRequest: WIDTH,
      heightRequest: height,
      focusable: true,
      accessibleRole: Gtk.AccessibleRole.GROUP,
      cssClasses: ['card'],
      overflow: Gtk.Overflow.HIDDEN,
    })
    this._at = side.guess.hand
    this._wire()
  }

  /** Show the dot for `which` at `at`, in px from the upper left of the picture. */
  showPoint(which: SetPoint, at: Point): void {
    this._which = which
    this._at = at
    this.queue_draw()
  }

  /** Where the dot is, as the sheet keeps it. */
  get place(): SheetPoint {
    return placeAt(this._at, this.side.guess[this._which], this.side)
  }

  /** Where the dot is drawn, in px of the widget. */
  get dot(): Point {
    const { zoom, left, top } = this._view()
    return { x: left + this._at.x * zoom, y: top + this._at.y * zoom }
  }

  private _wire(): void {
    const drag = new Gtk.GestureDrag()
    const signals = signalsOf(this)
    signals.connect(drag, 'drag-begin', () => {
      this.grab_focus()
      drag.set_state(Gtk.EventSequenceState.CLAIMED)
      this._from = this._at
    })
    signals.connect(drag, 'drag-update', (_drag: Gtk.GestureDrag, dx: number, dy: number) => this.dragBy(dx, dy))
    signals.connect(drag, 'drag-end', (_drag: Gtk.GestureDrag, dx: number, dy: number) => {
      const [, x, y] = drag.get_start_point()
      if (Math.hypot(dx, dy) < TAP_PX) this.tapAt(x, y)
      this._from = null
    })
    this.add_controller(drag)
    onArrows(this, 0, (dx, dy) => {
      this._put({ x: this._at.x + dx, y: this._at.y + dy })
      return true
    })
    signals.connect(this, 'notify::has-focus', () => this.queue_draw())
  }

  /** The finger is that far from where it began, in px of the widget. */
  dragBy(dx: number, dy: number): void {
    const from = this._from ?? this._at
    const { zoom } = this._view()
    if (Math.hypot(dx, dy) >= TAP_PX) this._put({ x: from.x + dx / zoom, y: from.y + dy / zoom })
  }

  tapAt(x: number, y: number): void {
    const { zoom, left, top } = this._view()
    this._put({ x: (x - left) / zoom, y: (y - top) / zoom })
  }

  private _put(at: Point): void {
    const { x, y } = placeAt(at, this.side.guess[this._which], this.side)
    const next = { x: x + this.side.width / 2, y }
    if (next.x === this._at.x && next.y === this._at.y) return
    this._at = next
    this.queue_draw()
    this.emit('moved')
  }

  /** Whole pixels where the picture is small enough for that. */
  private _view(): { zoom: number; left: number; top: number } {
    const { width, height } = this.side
    const [wide, tall] = [this.get_width() || WIDTH, this.get_height() || this.heightRequest]
    const fits = Math.min(wide / width, tall / height)
    const zoom = fits >= 1 ? Math.floor(fits) : fits
    return { zoom, left: Math.floor((wide - width * zoom) / 2), top: Math.floor((tall - height * zoom) / 2) }
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const { zoom, left, top } = this._view()
    snapshot.save()
    snapshot.translate(new Graphene.Point({ x: left, y: top }))
    this.side.picture.snapshot(snapshot, this.side.width * zoom, this.side.height * zoom)
    snapshot.restore()
    const { x, y } = this.dot
    // Light in dark, so one sees it on every picture; larger while the arrows move it.
    const radius = this.has_visible_focus() ? RADIUS + 2 : RADIUS
    ring(snapshot, x, y, radius, 4, '#1e1e1e')
    ring(snapshot, x, y, radius - 1, 2, '#ffffff')
  }
}

function ring(snapshot: Gtk.Snapshot, x: number, y: number, radius: number, thick: number, colour: string): void {
  const area = new Graphene.Rect().init(x - radius, y - radius, 2 * radius, 2 * radius)
  const outline = new Gsk.RoundedRect().init_from_rect(area, radius)
  const paint = new Gdk.RGBA()
  paint.parse(colour)
  snapshot.append_border(outline, Array(4).fill(thick), Array(4).fill(paint))
}

GObject.type_ensure(PointCanvas.$gtype)
