import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import { signalsOf } from '../../utils/discard.ts'
import { onArrows } from '../../utils/row-keys.ts'
import { colour, frame, LIGHT_RIM, rect, ring } from '../picture/canvas-paint.ts'
import { drawPart, type PicturePart, partOf } from '../picture/picture-part.ts'

/** How often it got wider and taller. */
export interface PullSteps {
  readonly wider: number
  readonly taller: number
}

/** What can be pulled. */
export interface PulledShape {
  /** How many pixels it gets with one step; 0 where it does not grow that way. */
  readonly step: { readonly width: number; readonly height: number }
  /** It, so many steps larger. */
  picture(steps: PullSteps): Picture
}

/** The colour of the frame a building has on the map. */
const BLUE = colour('#3584e4')
const CORNER = 11
/** From its middle, for a finger. */
const REACH = 28
/** Around the picture, so the corner is whole. */
const RIM = 18
/** Nobody looks at one that is larger still. */
const MOST_STEPS = 12
const LEAST_WIDTH = 160
const LEAST_HEIGHT = 150
const ONE: PullSteps = { wider: 1, taller: 1 }

/** A picture on the ground of the game, one step larger already, with the corner one pulls. */
export class PulledView extends Gtk.Widget {
  private _shape: PulledShape | null = null
  private _ground: { readonly part: PicturePart; readonly tile: number } | null = null
  private _steps: PullSteps = ONE
  private _from: PullSteps | null = null
  private _seen: PicturePart | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgPulledView' }, PulledView)
  }

  constructor(params: Partial<Gtk.Widget.ConstructorProps> = {}) {
    super({
      focusable: true,
      overflow: Gtk.Overflow.HIDDEN,
      accessibleRole: Gtk.AccessibleRole.GROUP,
      cssClasses: ['in-game-view', 'pulled-view'],
      ...params,
    })
    this._wire()
  }

  /** `tile` = how wide one of the ground is. */
  setGround(part: PicturePart | null, tile: number): void {
    this._ground = part && { part, tile }
    this.queue_draw()
  }

  /** What is pulled from now on. It stays as large as it was. */
  setShape(shape: PulledShape): void {
    this._shape = shape
    this._show(this._steps)
  }

  get steps(): PullSteps {
    return this._steps
  }

  /** Where the corner is, in px of the widget; `null` where nothing grows. */
  get corner(): { readonly x: number; readonly y: number } | null {
    const { step } = this._shape ?? {}
    if (!step || (!step.width && !step.height) || !this._seen) return null
    const { x, y, zoom } = this._place()
    return { x: x + this._seen.area.width * zoom, y: y + this._seen.area.height * zoom }
  }

  private _wire(): void {
    const drag = new Gtk.GestureDrag()
    const signals = signalsOf(this)
    signals.connect(drag, 'drag-begin', (_drag: Gtk.GestureDrag, x: number, y: number) => {
      const { corner } = this
      if (!corner || Math.hypot(x - corner.x, y - corner.y) > REACH) {
        drag.set_state(Gtk.EventSequenceState.DENIED)
        return
      }
      this.grab_focus()
      drag.set_state(Gtk.EventSequenceState.CLAIMED)
      this._from = this._steps
    })
    signals.connect(drag, 'drag-update', (_drag: Gtk.GestureDrag, dx: number, dy: number) => this.pullBy(dx, dy))
    signals.connect(drag, 'drag-end', () => {
      this._from = null
    })
    this.add_controller(drag)
    onArrows(this, 0, (dx, dy) => this._pull({ wider: this._steps.wider + dx, taller: this._steps.taller + dy }))
    signals.connect(this, 'notify::has-focus', () => this.queue_draw())
  }

  /** The finger is that far from where it took the corner. */
  pullBy(dx: number, dy: number): void {
    const { step } = this._shape ?? {}
    if (!step) return
    const from = this._from ?? this._steps
    const { zoom } = this._place()
    const more = (by: number, size: number) => (size > 0 ? Math.round(by / (size * zoom)) : 0)
    this._pull({ wider: from.wider + more(dx, step.width), taller: from.taller + more(dy, step.height) })
  }

  /** Answers whether it is another size now. */
  private _pull(wanted: PullSteps): boolean {
    const before = this._steps
    this._show(wanted)
    return before.wider !== this._steps.wider || before.taller !== this._steps.taller
  }

  /** As near to `wanted` as there is room. */
  private _show({ wider, taller }: PullSteps): void {
    const shape = this._shape
    if (!shape) return
    const { zoom, x, y } = this._place()
    const least = shape.picture({ wider: 0, taller: 0 })
    const within = (steps: number, room: number, size: number, step: number) => {
      // Before it is on the screen there is no room yet.
      const most = room > 0 && step > 0 ? Math.floor((room / zoom - size) / step) : 1
      return Math.max(0, Math.min(steps, Math.max(1, most), MOST_STEPS))
    }
    this._steps = {
      wider: shape.step.width
        ? within(wider, this.get_width() - x - RIM, least.width, shape.step.width)
        : this._steps.wider,
      taller: shape.step.height
        ? within(taller, this.get_height() - y - RIM, least.height, shape.step.height)
        : this._steps.taller,
    }
    this._seen = partOf(shape.picture(this._steps))
    this.queue_draw()
  }

  /** Where its corner at the top left stays while it is pulled: two steps larger it is in the middle. */
  private _place(): { readonly zoom: number; readonly x: number; readonly y: number } {
    const shape = this._shape
    if (!shape) return { zoom: 1, x: RIM, y: RIM }
    const least = shape.picture({ wider: 0, taller: 0 })
    const [width, height] = [this.get_width(), this.get_height()]
    const size = { width: least.width + 2 * shape.step.width, height: least.height + 2 * shape.step.height }
    const fits = Math.min((width - 2 * RIM) / size.width, (height - 2 * RIM) / size.height)
    const zoom = fits >= 1 ? Math.floor(fits) : Math.max(0.25, Math.floor(fits * 4) / 4)
    const at = (room: number, full: number) => Math.max(RIM, Math.round((room - full * zoom) / 2))
    return { zoom, x: at(width, size.width), y: at(height, size.height) }
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const least = orientation === Gtk.Orientation.HORIZONTAL ? LEAST_WIDTH : LEAST_HEIGHT
    return [least, least, -1, -1]
  }

  vfunc_size_allocate(width: number, height: number, baseline: number): void {
    super.vfunc_size_allocate(width, height, baseline)
    this._show(this._steps)
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const [width, height] = [this.get_width(), this.get_height()]
    const { zoom, x, y } = this._place()
    if (this._ground) {
      const { part, tile } = this._ground
      const size = tile * zoom
      snapshot.push_repeat(rect(0, 0, width, height), rect(x % size, y % size, size, size))
      drawPart(snapshot, part, x % size, y % size, size / part.area.width)
      snapshot.pop()
    }
    if (!this._seen) return
    drawPart(snapshot, this._seen, x, y, zoom)
    const { corner } = this
    if (!corner) return
    frame(snapshot, rect(x - 2, y - 2, corner.x - x + 4, corner.y - y + 4), BLUE, 2)
    const radius = this.has_visible_focus() ? CORNER + 3 : CORNER
    ring(snapshot, corner.x, corner.y, radius, radius, BLUE)
    ring(snapshot, corner.x, corner.y, radius, 3, LIGHT_RIM)
  }
}
