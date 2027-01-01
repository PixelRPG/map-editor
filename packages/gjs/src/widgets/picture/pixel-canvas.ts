import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { type Area, colourAt, type HandPoint, isWithin, type Picture, type Place } from '@pixelrpg/drawing'
import { clampZoom } from '@pixelrpg/engine'

import { signalsOf } from '../../utils/discard.ts'
import { textureOf } from '../cast/drawing-picture.ts'
import { attachMultiFingerTap } from '../engine/multi-finger-tap.ts'
import { attachPinchZoom } from '../engine/pinch-zoom.ts'
import { type Spot, spotBeside, viewWithSpot } from './beside-frame.ts'
import { colour, DARK_RIM, dashes, frame, LIGHT_RIM, rect } from './canvas-paint.ts'
import { FingerLens } from './finger-lens.ts'
import { drawFriendPens, type FriendPen } from './friend-pens.ts'
import {
  type CanvasView,
  FINGERTIP,
  heldInside,
  lensFor,
  MAX_PIXEL,
  movedBy,
  placeAt,
  wholeView,
  withPlaceInView,
  zoomedAbout,
} from './pixel-canvas.geometry.ts'
import { RestingHand } from './resting-hand.ts'

const PAPER = colour('#ffffff')
const CHEQUER = colour('#e4e4ea')
const LINE = colour('rgba(40,40,60,0.16)')
const EIGHTH_LINE = colour('rgba(40,40,60,0.42)')
/** How much one sees of what lies below: enough to follow it, too little to take it for drawn. */
const FAINT = 0.4
/** Of a figure to go by, which may be larger than what is drawn: its rest is not to look like a part of it. */
export const FAINT_GUIDE = 0.27
/** From this size of a pixel on lines between them help; below they would hide the picture. */
const LINES_FROM = 8
const SMALLEST = 200
/** With a card beside it: on a small phone with very large letters the words need the room. */
const SMALLEST_BESIDE = 110
const WHEEL_STEP = 40
/** So far a hand trembles that means to rest: a fingertip rolls, a mouse and a pen lie better. */
const FINGER_SLOP = 12
const PEN_SLOP = 6

const STEPS: ReadonlyMap<number, readonly [number, number]> = new Map([
  [Gdk.KEY_Left, [-1, 0]],
  [Gdk.KEY_KP_Left, [-1, 0]],
  [Gdk.KEY_Right, [1, 0]],
  [Gdk.KEY_KP_Right, [1, 0]],
  [Gdk.KEY_Up, [0, -1]],
  [Gdk.KEY_KP_Up, [0, -1]],
  [Gdk.KEY_Down, [0, 1]],
  [Gdk.KEY_KP_Down, [0, 1]],
])
const EVEN_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Shift_L, Gdk.KEY_Shift_R])
const PRESS_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_space])

/** Every place is a column and a row, and may lie outside of the picture. */
export interface PixelCanvasSignals extends Gtk.Widget.SignalSignatures {
  /** The hand came down, moved while it was down, and went up. */
  'stroke-began': (column: number, row: number) => void
  'stroke-moved': (column: number, row: number) => void
  'stroke-ended': () => void
  /** The hand rests in the middle of a stroke, see {@link PixelCanvas.handWay}. */
  'hand-rested': () => void
  /** It was no stroke: a second finger came to zoom. */
  'stroke-dropped': () => void
  /** Shift went down or up in the middle of a shape, see {@link PixelCanvas.isEven}. */
  'even-changed': () => void
  /** An arrow while there is a frame, see {@link PixelCanvas.setFrame}: it goes there instead of the keys. */
  'frame-pushed': (columns: number, rows: number) => void
  /** There is another {@link PixelCanvas.frameSpot}. */
  'spot-changed': () => void
  /** The right button: whatever is in hand, this colour is meant. */
  'colour-picked': (column: number, row: number) => void
  /** The keys went to this pixel. */
  'cursor-moved': (column: number, row: number) => void
  /** There is another {@link PixelCanvas.penPlace}. */
  'pen-moved': () => void
  /** Two or three fingers tapped. */
  'fingers-tapped': (fingers: number) => void
}

/**
 * One picture, large enough to hit every pixel of it. It shows the picture it is
 * given and says where the hand is; what a stroke does to it is the page's.
 *
 * One finger, the pen or the left button draws. Two fingers, or the wheel, move
 * and zoom: a second finger takes back the stroke the first one began. With the
 * keyboard the arrows move a frame from pixel to pixel, Space and Enter draw,
 * and Shift with the arrows draws a line.
 *
 * A shape has two ends ({@link setSpans}). With the keyboard Space or Enter sets
 * the first one, the arrows move the other, Space or Enter is done with it and
 * Escape drops it.
 */
export class PixelCanvas extends Gtk.Widget {
  private _picture: Picture | null = null
  private _texture: Gdk.Texture | null = null
  private _below: Gdk.Texture | null = null
  private _faintness = FAINT
  private _isMirrored = false
  private _view: CanvasView = { zoom: 1, x: 0, y: 0 }
  /** Somebody zoomed: a window of another size does not take that away. */
  private _isZoomed = false
  private _isBeside = false
  private _isDown = false
  /** What is in hand goes from one point to another. */
  private _isSpanning = false
  /** The shape in progress was begun with the keys, so no hand will go up. */
  private _isByKeys = false
  private _isEven = false
  private _frame: Area | null = null
  private _spot: Spot | null = null
  private _fingers = 0
  /** Two fingers were down and one still is. */
  private _isAfterMany = false
  /** How far the wheel was turned since the last step of the zoom. */
  private _turned = 0
  /** Where the keys are. */
  private _cursor: Place | null = null
  /** Where the pointer is. */
  private _hover: Place | null = null
  /** Where the hand was seen last, of whatever kind it is. */
  private _pen: Place | null = null
  private _friendPens: readonly FriendPen[] = []
  private readonly _lens: FingerLens
  private readonly _hand = new RestingHand(this, () => this.emit('hand-rested'))
  private _canTake = true

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPixelCanvas',
        Signals: {
          'stroke-began': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
          'stroke-moved': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
          'stroke-ended': {},
          'hand-rested': {},
          'stroke-dropped': {},
          'even-changed': {},
          'frame-pushed': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
          'spot-changed': {},
          'colour-picked': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
          'cursor-moved': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
          'pen-moved': {},
          'fingers-tapped': { param_types: [GObject.TYPE_INT] },
        },
      },
      PixelCanvas,
    )
  }

  declare connect: GObject.SignalMethods<this, PixelCanvasSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PixelCanvasSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PixelCanvasSignals>['emit']

  constructor(params: Partial<Gtk.Widget.ConstructorProps> = {}) {
    super({
      hexpand: true,
      vexpand: true,
      focusable: true,
      overflow: Gtk.Overflow.HIDDEN,
      accessibleRole: Gtk.AccessibleRole.GROUP,
      cursor: Gdk.Cursor.new_from_name('crosshair', null),
      ...params,
    })
    this._lens = new FingerLens(this, {
      lensFor: (x, y) => lensFor(placeAt(this._view, x, y), x, y, this._room),
      drawPicture: (snapshot, view) => this._drawPicture(snapshot, view),
      takeColour: (x, y) => this._takeColour(placeAt(this._view, x, y)),
    })
    this._countFingers()
    this._listenToDrag()
    this._listenToPointer()
    this._listenToFingers()
    this._listenToKeys()
  }

  setPicture(picture: Picture): void {
    const isSameSize = this._picture?.width === picture.width && this._picture.height === picture.height
    this._picture = picture
    this._texture = textureOf(picture)
    if (!isSameSize) this._lookAtAll()
    this.queue_draw()
  }

  /** Lies faintly under the picture, to draw along it. It is no part of it: no colour is picked from it. */
  setBelow(picture: Picture | null, faintness = FAINT): void {
    this._faintness = faintness
    this._below = picture && textureOf(picture)
    this.queue_draw()
  }

  /** Show the line both sides are drawn along. */
  setMirrored(isMirrored: boolean): void {
    this._isMirrored = isMirrored
    this.queue_draw()
  }

  /** Whether a finger that stays takes the colour below it. */
  setTakesColour(canTake: boolean): void {
    this._canTake = canTake
  }

  /** Whether what is in hand has two ends, so that the keys draw it in two steps. */
  setSpans(isSpanning: boolean): void {
    this._isSpanning = isSpanning
  }

  /** A frame around a part of the picture. The arrows move it, and Space and Enter are left to the page. */
  setFrame(frame: Area | null): void {
    this._frame = frame
    this._standStill()
    this._showCursor()
    this.queue_draw()
  }

  /** Where there is room beside the frame for its buttons; `null` without one, and while a hand is at it. */
  get frameSpot(): Spot | null {
    return this._spot
  }

  /** Whether Shift is held: all sides of a shape are to be equally long. */
  get isEven(): boolean {
    return this._isEven
  }

  /** The way of the hand that draws, in pixels of the picture; empty for a stroke by keys. */
  get handWay(): readonly HandPoint[] {
    return this._hand.way
  }

  /** The stroke became something else under the resting hand: it stays so until the hand clearly moves on. */
  holdHand(): void {
    this._hand.hold()
  }

  /** Whatever is being drawn is done, as if the hand went up here. */
  finish(): void {
    this._end()
  }

  /** The pixel the keys are on; `null` before the first one. */
  get cursorPlace(): Place | null {
    return this._cursor
  }

  /** The pixel the frame is on now, of the pointer or of the keys. */
  get framedPlace(): Place | null {
    return this._hover ?? (this.has_visible_focus() ? this._cursor : null)
  }

  /** Where somebody else is to see our hand. A finger that was lifted is still there, a mouse that left is not. */
  get penPlace(): Place | null {
    return this._pen
  }

  /** Where the others draw on this picture. */
  setFriendPens(pens: readonly FriendPen[]): void {
    this._friendPens = pens
    this.queue_draw()
  }

  /** One step nearer (above 0) or farther away (below 0), about the keys' pixel or the middle. */
  zoomBy(direction: number): void {
    const at = this._cursor && this.has_visible_focus() ? this._cursor : null
    const { zoom, x, y } = this._view
    const point: [number, number] = at
      ? [x + (at.column + 0.5) * zoom, y + (at.row + 0.5) * zoom]
      : [this.get_width() / 2, this.get_height() / 2]
    this._zoomAbout(zoomStep(zoom, direction), ...point)
  }

  zoomToAll(): void {
    this._isZoomed = false
    this._lookAtAll()
    this.queue_draw()
  }

  get zoom(): number {
    return this._view.zoom
  }

  vfunc_measure(): [number, number, number, number] {
    const smallest = this._isBeside ? SMALLEST_BESIDE : SMALLEST
    return [smallest, smallest, -1, -1]
  }

  /** Something else needs room on the page, so this may get smaller than usual. It still takes all there is. */
  setBeside(isBeside: boolean): void {
    if (isBeside === this._isBeside) return
    this._isBeside = isBeside
    this.queue_resize()
  }

  vfunc_unmap(): void {
    // Before the gestures are cancelled, which would drop the stroke.
    this.finish()
    super.vfunc_unmap()
  }

  vfunc_size_allocate(width: number, height: number, baseline: number): void {
    super.vfunc_size_allocate(width, height, baseline)
    this._lookAtAll()
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    if (!this._picture || !this._texture) return
    const { zoom, x, y } = this._view
    const [width, height] = [this._picture.width * zoom, this._picture.height * zoom]
    this._drawPicture(snapshot, this._view)
    if (this._isMirrored) this._drawMirrorLine(snapshot, x + width / 2, y, height)
    drawFriendPens(this, snapshot, this._friendPens, this._view)
    this._drawCursor(snapshot)
    this._drawFrame(snapshot)
    this._lens.snapshot(snapshot)
  }

  private _drawPicture(snapshot: Gtk.Snapshot, view: CanvasView): void {
    if (!this._picture || !this._texture) return
    const { width, height } = this._picture
    this._drawPaper(snapshot, view, this._picture)
    const area = rect(view.x, view.y, width * view.zoom, height * view.zoom)
    if (this._below) {
      snapshot.push_opacity(this._faintness)
      snapshot.append_scaled_texture(this._below, Gsk.ScalingFilter.NEAREST, area)
      snapshot.pop()
    }
    snapshot.append_scaled_texture(this._texture, Gsk.ScalingFilter.NEAREST, area)
    if (view.zoom >= LINES_FROM) this._drawLines(snapshot, view, this._picture)
  }

  /** Where nothing is drawn one sees a chequer of half pixels, so nobody takes it for a colour. */
  private _drawPaper(snapshot: Gtk.Snapshot, { zoom, x, y }: CanvasView, { width, height }: Picture): void {
    const half = zoom / 2
    const paper = rect(x, y, width * zoom, height * zoom)
    snapshot.append_color(PAPER, paper)
    snapshot.push_repeat(paper, rect(x, y, zoom, zoom))
    snapshot.append_color(CHEQUER, rect(x + half, y, half, half))
    snapshot.append_color(CHEQUER, rect(x, y + half, half, half))
    snapshot.pop()
  }

  private _drawLines(snapshot: Gtk.Snapshot, { zoom, x, y }: CanvasView, { width, height }: Picture): void {
    const kind = (at: number) => (at % 8 === 0 ? EIGHTH_LINE : LINE)
    for (let column = 0; column <= width; column++) {
      snapshot.append_color(kind(column), rect(Math.round(x + column * zoom), y, 1, height * zoom))
    }
    for (let row = 0; row <= height; row++) {
      snapshot.append_color(kind(row), rect(x, Math.round(y + row * zoom), width * zoom, 1))
    }
  }

  private _drawMirrorLine(snapshot: Gtk.Snapshot, x: number, y: number, height: number): void {
    const [found, themed] = this.get_style_context().lookup_color('accent_bg_color')
    const line = found ? themed : this.get_color()
    for (let at = 0; at < height; at += 10) {
      const length = Math.min(6, height - at)
      snapshot.append_color(LIGHT_RIM, rect(x - 2, y + at, 4, length))
      snapshot.append_color(line, rect(x - 1, y + at, 2, length))
    }
  }

  private _drawFrame(snapshot: Gtk.Snapshot): void {
    if (!this._frame) return
    const { zoom, x, y } = this._view
    const { row, column, width, height } = this._frame
    dashes(snapshot, rect(x + column * zoom - 1, y + row * zoom - 1, width * zoom + 2, height * zoom + 2))
  }

  /** Light within dark, so it is seen on every colour. */
  private _drawCursor(snapshot: Gtk.Snapshot): void {
    const at = this.framedPlace
    if (!at || !this._isInside(at)) return
    // The keys move the whole frame now.
    if (this._frame && !this._isDown && !this._hover) return
    const { zoom, x, y } = this._view
    const [left, top] = [x + at.column * zoom, y + at.row * zoom]
    frame(snapshot, rect(left - 3, top - 3, zoom + 6, zoom + 6), DARK_RIM, 4)
    frame(snapshot, rect(left - 2, top - 2, zoom + 4, zoom + 4), LIGHT_RIM, 2)
  }

  private _tellPen(place: Place | null): void {
    const pen = place && this._isInside(place) ? place : null
    if (pen?.row === this._pen?.row && pen?.column === this._pen?.column) return
    this._pen = pen
    this.emit('pen-moved')
  }

  private _isInside({ row, column }: Place): boolean {
    const { width = 0, height = 0 } = this._picture ?? {}
    return row >= 0 && column >= 0 && row < height && column < width
  }

  private get _room() {
    return { width: this.get_width(), height: this.get_height() }
  }

  /** The whole picture again, or what somebody zoomed to, kept inside. */
  private _lookAtAll(): void {
    if (!this._picture) return
    this._view = this._isZoomed
      ? heldInside(this._view, this._picture, this._room)
      : wholeView(this._picture, this._room)
    this._giveWay()
    this._tellSpot()
  }

  /** The picture is as somebody wants it to be seen, but leaves a place for the buttons of the frame. */
  private _standStill(): void {
    // Below a hand nothing moves.
    if (this._isDown || !this.get_width()) return
    if (this._frame || !this._isZoomed) this._lookAtAll()
    this._tellSpot()
    this.queue_draw()
  }

  private _giveWay(): void {
    if (!this._picture || !this._frame || this._isDown) return
    this._view = viewWithSpot(this._frame, this._view, this._picture, this._room)
  }

  private _tellSpot(): void {
    const was = this._spot
    const { _picture: picture, _frame: frame } = this
    const spot = picture && frame && !this._isDown ? spotBeside(frame, this._view, picture, this._room) : null
    if (was?.x === spot?.x && was?.y === spot?.y && was?.isColumn === spot?.isColumn) return
    this._spot = spot
    this.emit('spot-changed')
  }

  private _look(view: CanvasView): void {
    if (!this._picture) return
    this._view = heldInside(view, this._picture, this._room)
    this._isZoomed = this._view.zoom > wholeView(this._picture, this._room).zoom
    if (!this._isZoomed) this._giveWay()
    this._tellSpot()
    this.queue_draw()
  }

  private get _zoomRange() {
    const whole = this._picture ? wholeView(this._picture, this._room).zoom : 1
    return { min: whole, max: Math.max(whole, MAX_PIXEL) }
  }

  private _zoomAbout(zoom: number, x: number, y: number): void {
    this._look(zoomedAbout(this._view, clampZoom(zoom, this._zoomRange), x, y))
  }

  /** Before anybody else hears of a finger: with the second one the stroke is none. */
  private _countFingers(): void {
    const touches = new Gtk.EventControllerLegacy({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    signalsOf(this).connect(touches, 'event', (_controller: unknown, event: Gdk.Event) => {
      const type = event.get_event_type()
      if (type === Gdk.EventType.TOUCH_BEGIN) this._onFingers(this._fingers + 1)
      if (type === Gdk.EventType.TOUCH_END || type === Gdk.EventType.TOUCH_CANCEL) this._onFingers(this._fingers - 1)
      return Gdk.EVENT_PROPAGATE
    })
    this.add_controller(touches)
  }

  private _onFingers(count: number): void {
    const wasMany = this._fingers > 1
    this._fingers = Math.max(0, count)
    if (this._fingers > 1) this._dropStroke()
    // The last of two fingers draws nothing on its way up.
    this._isAfterMany = this._fingers > 0 && (wasMany || this._isAfterMany || this._fingers > 1)
  }

  private _listenToDrag(): void {
    const drag = new Gtk.GestureDrag()
    let from: readonly [number, number] = [0, 0]
    const signals = signalsOf(this)
    signals.connect(drag, 'drag-begin', (_drag: unknown, x: number, y: number) => {
      if (this._isAfterMany) return
      // Else a sheet on a phone would be pulled down by the finger that draws.
      drag.set_state(Gtk.EventSequenceState.CLAIMED)
      from = [x, y]
      this.grab_focus()
      this._setEven(isShifted(drag.get_current_event_state()))
      this._touch(x, y)
    })
    signals.connect(drag, 'drag-update', (_drag: unknown, dx: number, dy: number) => {
      this._slide(from[0] + dx, from[1] + dy)
    })
    signals.connect(drag, 'drag-end', () => this._end())
    signals.connect(drag, 'cancel', () => this._dropStroke())
    this.add_controller(drag)
  }

  /** The dot it began with goes again, for no dot was meant. */
  private _takeColour({ column, row }: Place): void {
    this._isDown = false
    this._hand.stop()
    this.emit('stroke-dropped')
    this.emit('colour-picked', column, row)
  }

  /** The hand comes down on this point. */
  private _touch(x: number, y: number): void {
    const place = placeAt(this._view, x, y)
    const below = this._picture && this._isInside(place) ? colourAt(this._picture, place.column, place.row) : null
    this._begin(place)
    this._hand.begin(x, y, this._pointAt(x, y), this._fingers > 0 ? FINGER_SLOP : PEN_SLOP)
    // A pen and a mouse hide nothing.
    if (this._fingers !== 1) return
    const isCovered = this._picture && below && colourAt(this._picture, place.column, place.row) !== below
    this._lens.begin(x, y, this._canTake && isCovered ? below : null, this._view.zoom < FINGERTIP)
  }

  private _slide(x: number, y: number): void {
    if (!this._isDown) return
    const { row, column } = placeAt(this._view, x, y)
    this._hover = this._fingers > 0 ? null : { row, column }
    this._lens.move(x, y)
    this._tellPen({ row, column })
    if (this._hand.move(x, y, this._pointAt(x, y))) this.emit('stroke-moved', column, row)
  }

  private _pointAt(x: number, y: number): HandPoint {
    return { x: (x - this._view.x) / this._view.zoom, y: (y - this._view.y) / this._view.zoom }
  }

  private _begin({ row, column }: Place, isByKeys = false): void {
    // One that was begun with the keys, and now the mouse comes.
    this._end()
    this._isDown = true
    this._isByKeys = isByKeys
    this._tellPen({ row, column })
    this._tellSpot()
    this._cursor = this._isInside({ row, column }) ? { row, column } : this._cursor
    this.emit('stroke-began', column, row)
  }

  private _end(): void {
    this._lens.drop()
    if (!this._isDown) return
    this._isDown = false
    this.emit('stroke-ended')
    this._hand.stop()
    this._standStill()
  }

  private _setEven(isEven: boolean): void {
    if (this._isEven === isEven) return
    this._isEven = isEven
    if (this._isDown && this._isSpanning) this.emit('even-changed')
  }

  private _dropStroke(): void {
    this._lens.drop()
    if (!this._isDown) return
    this._isDown = false
    this._hand.stop()
    this.emit('stroke-dropped')
    // Two fingers are at the picture now, it must not go away under them.
    this._tellSpot()
  }

  private _listenToPointer(): void {
    const motion = new Gtk.EventControllerMotion()
    const signals = signalsOf(this)
    signals.connect(motion, 'motion', (_motion: unknown, x: number, y: number) => {
      // A finger is no pointer: nothing stays there when it is gone.
      this._showHover(this._fingers > 0 ? null : placeAt(this._view, x, y))
    })
    signals.connect(motion, 'leave', () => this._showHover(null))
    this.add_controller(motion)

    const second = new Gtk.GestureClick({ button: Gdk.BUTTON_SECONDARY })
    signals.connect(second, 'pressed', (_click: unknown, _times: number, x: number, y: number) => {
      const place = placeAt(this._view, x, y)
      this.emit('colour-picked', place.column, place.row)
    })
    this.add_controller(second)

    const wheel = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.BOTH_AXES })
    signals.connect(wheel, 'scroll', (_wheel: unknown, dx: number, dy: number) => this._onWheel(wheel, dx, dy))
    this.add_controller(wheel)
  }

  private _onWheel(wheel: Gtk.EventControllerScroll, dx: number, dy: number): boolean {
    const held = wheel.get_current_event_state()
    if (!(held & Gdk.ModifierType.CONTROL_MASK)) {
      this._look(movedBy(this._view, -dx * WHEEL_STEP, -dy * WHEEL_STEP))
      return true
    }
    // A touchpad tells of small parts of a turn.
    this._turned += dy
    if (Math.abs(this._turned) < 1) return true
    const [located, x, y] = this._pointIn(wheel.get_current_event())
    const zoom = zoomStep(this._view.zoom, -this._turned)
    this._turned = 0
    this._zoomAbout(zoom, located ? x : this.get_width() / 2, located ? y : this.get_height() / 2)
    return true
  }

  /** Where the pointer is in here; its event counts from the corner of the window. */
  private _pointIn(event: Gdk.Event | null): [boolean, number, number] {
    const native = this.get_native()
    const [located, x, y] = event?.get_position() ?? [false, 0, 0]
    if (!located || !native) return [false, 0, 0]
    const [left, top] = native.get_surface_transform()
    const [isThere, point] = native.compute_point(this, new Graphene.Point({ x: x - left, y: y - top }))
    return [isThere, point.x, point.y]
  }

  private _showHover(place: Place | null): void {
    const was = this._hover
    if (was?.row === place?.row && was?.column === place?.column) return
    this._hover = place
    this._showCursor()
    // The last finger went up: it is where it drew.
    if (place || this._fingers === 0) this._tellPen(place)
    this.queue_draw()
  }

  private _showCursor(): void {
    const isOnFrame = !!this._frame && !!this._hover && isWithin(this._frame, this._hover)
    const name = isOnFrame ? 'move' : 'crosshair'
    if (this.get_cursor()?.get_name() !== name) this.set_cursor_from_name(name)
  }

  private _listenToFingers(): void {
    const pinch = attachPinchZoom(this, {
      isPlaying: () => false,
      stepPlayZoom: () => {},
      ownsFingers: () => false,
      getCameraZoom: () => this._view.zoom,
      zoomAboutPoint: (zoom, x, y) => this._zoomAbout(zoom, x, y),
      panCameraBy: (dx, dy) => this._look(movedBy(this._view, dx, dy)),
      zoomRange: () => this._zoomRange,
    })
    const taps = attachMultiFingerTap(this, (fingers) => this.emit('fingers-tapped', fingers))
    // Their handlers reach this canvas, so with them it would stay for ever.
    signalsOf(this).onEnd(() => {
      this.remove_controller(pinch)
      this.remove_controller(taps)
    })
  }

  private _listenToKeys(): void {
    const keys = new Gtk.EventControllerKey()
    const signals = signalsOf(this)
    signals.connect(keys, 'key-pressed', (_keys: unknown, key: number, _code: number, held: Gdk.ModifierType) =>
      this._onKey(key, held),
    )
    signals.connect(keys, 'key-released', (_keys: unknown, key: number) => {
      if (EVEN_KEYS.has(key)) this._setEven(false)
    })
    this.add_controller(keys)
    signals.connect(this, 'notify::has-focus', () => {
      if (!this.has_focus && this._isByKeys) this._end()
      this.queue_draw()
    })
  }

  private _onKey(key: number, held: Gdk.ModifierType): boolean {
    // With every key: Shift may have gone up while the keys were elsewhere.
    this._setEven(EVEN_KEYS.has(key) || isShifted(held))
    if (held & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.SUPER_MASK)) return false
    const step = STEPS.get(key)
    const isAboutFrame = !!this._frame && !this._isDown
    if (step && isAboutFrame) this._push(step)
    else if (step) this._walk(step, isShifted(held))
    else if (PRESS_KEYS.has(key) && !isAboutFrame) this._press()
    else if (key === Gdk.KEY_Escape && this._isDown && this._isSpanning) this._dropStroke()
    else return false
    return true
  }

  private _push([dx, dy]: readonly [number, number]): void {
    this.emit('frame-pushed', dx, dy)
    if (!this._frame) return
    // The keys go on from there, and one sees where it is.
    this._cursor = this._heldInside({ row: this._frame.row, column: this._frame.column })
    this._look(withPlaceInView(this._view, this._cursor, this._room))
  }

  private _heldInside({ row, column }: Place): Place {
    const { width = 1, height = 1 } = this._picture ?? {}
    return { row: Math.min(height - 1, Math.max(0, row)), column: Math.min(width - 1, Math.max(0, column)) }
  }

  private _walk([dx, dy]: readonly [number, number], isDrawing: boolean): void {
    if (!this._picture) return
    const was = this._cursor
    const now = was ? this._heldInside({ row: was.row + dy, column: was.column + dx }) : this._middle
    this._cursor = now
    this._hover = null
    this._tellPen(now)
    this._look(withPlaceInView(this._view, now, this._room))
    if (this._isSpanning) {
      if (this._isDown) this.emit('stroke-moved', now.column, now.row)
    } else if (isDrawing) {
      const from = was ?? now
      this.emit('stroke-began', from.column, from.row)
      this.emit('stroke-moved', now.column, now.row)
      this.emit('stroke-ended')
    }
    this.emit('cursor-moved', now.column, now.row)
  }

  private _press(): void {
    this._cursor ??= this._middle
    this._hover = null
    const { column, row } = this._cursor
    if (this._isDown && this._isByKeys) this._end()
    else {
      // Picking a colour gives the hand back what it held, so this may be another tool afterwards.
      const isSpanning = this._isSpanning
      this._begin(this._cursor, true)
      if (!isSpanning) this._end()
    }
    this.emit('cursor-moved', column, row)
  }

  private get _middle(): Place {
    const { width = 0, height = 0 } = this._picture ?? {}
    return { row: Math.floor(height / 2), column: Math.floor(width / 2) }
  }
}

GObject.type_ensure(PixelCanvas.$gtype)

function isShifted(held: Gdk.ModifierType): boolean {
  return (held & Gdk.ModifierType.SHIFT_MASK) !== 0
}

/** The next size of a pixel: a quarter more or less, always a whole one. */
function zoomStep(zoom: number, direction: number): number {
  const next = direction > 0 ? Math.max(zoom + 1, zoom * 1.25) : Math.min(zoom - 1, zoom / 1.25)
  return Math.max(1, Math.round(next))
}
