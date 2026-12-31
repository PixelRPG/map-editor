import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

/** A tap wanders less than this. */
const DRAG_FROM_PX = 8
/** So long the bars stay away after the last movement: one stroke is mostly followed by the next. */
export const BARS_RETURN_MS = 400

const PRESSED: readonly Gdk.EventType[] = [Gdk.EventType.BUTTON_PRESS, Gdk.EventType.TOUCH_BEGIN]
const MOVED: readonly Gdk.EventType[] = [Gdk.EventType.MOTION_NOTIFY, Gdk.EventType.TOUCH_UPDATE]
const LET_GO: readonly Gdk.EventType[] = [
  Gdk.EventType.BUTTON_RELEASE,
  Gdk.EventType.TOUCH_END,
  Gdk.EventType.TOUCH_CANCEL,
]
const SCROLLED: readonly Gdk.EventType[] = [Gdk.EventType.SCROLL, Gdk.EventType.TOUCHPAD_PINCH]

export interface BarsStepBackHosts {
  /** Where one paints or moves the view. */
  readonly canvas: Gtk.Widget
  /** What floats over it; each has the class `steps-back` in its template. */
  readonly bars: readonly Gtk.Widget[]
  /** `false` while a finger on the canvas means something else, as in a run. */
  readonly mayStepBack?: () => boolean
  /** The canvas once more, if it says itself when its view is moved. Then nothing else is listened to. */
  readonly mover?: Gtk.Widget & { readonly moving: boolean }
}

/**
 * Lets the bars over a canvas fade out while somebody draws on it or moves the
 * view, and brings them back right after. It only listens, to the canvas's own word
 * (`mover`) or to its events, and every event goes on to the canvas.
 *
 * A bar with the focus in it stays, and so do the others: who works by keys or
 * with a screen reader would stand on something that is not there. A press on
 * the canvas takes the focus there first, so a hand is not kept from it.
 */
export class BarsStepBack {
  private _from: readonly [number, number] | null = null
  private _isBack = false
  private _timeout = 0
  private _forgetFocus: (() => void) | null = null

  constructor(private readonly _hosts: BarsStepBackHosts) {
    if (_hosts.mover) this._followMover(_hosts.mover)
    else this._listenToEvents()
    _hosts.canvas.connect('map', () => this._watchFocus())
    _hosts.canvas.connect('unmap', () => {
      this._forgetFocus?.()
      this._forgetFocus = null
      this.comeBack()
    })
  }

  private _followMover(mover: Gtk.Widget & { readonly moving: boolean }): void {
    mover.connect('notify::moving', () => {
      if (mover.moving) this._stepBack()
      else this.comeBack()
    })
  }

  private _listenToEvents(): void {
    const events = new Gtk.EventControllerLegacy({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    events.connect('event', (_events, event) => {
      this._onEvent(event)
      return Gdk.EVENT_PROPAGATE
    })
    this._hosts.canvas.add_controller(events)
  }

  private _watchFocus(): void {
    const root = this._hosts.canvas.get_root()
    if (!root) return
    const watch = root.connect('notify::focus-widget', () => {
      if (this._isBack && this._hasFocus()) this.comeBack()
    })
    this._forgetFocus = () => root.disconnect(watch)
  }

  private _hasFocus(): boolean {
    const focus = this._hosts.canvas.get_root()?.get_focus()
    return focus ? this._hosts.bars.some((bar) => focus === bar || focus.is_ancestor(bar)) : false
  }

  get areBack(): boolean {
    return this._isBack
  }

  private _onEvent(event: Gdk.Event): void {
    const type = event.get_event_type()
    if (PRESSED.includes(type)) this._from = positionOf(event)
    else if (MOVED.includes(type)) this._onMoved(event)
    else if (LET_GO.includes(type)) {
      this._from = null
      if (this._isBack) this._returnSoon()
    } else if (SCROLLED.includes(type)) {
      this._stepBack()
      if (this._isBack) this._returnSoon()
    }
  }

  private _onMoved(event: Gdk.Event): void {
    if (!this._from) return
    const [x, y] = positionOf(event)
    if (Math.hypot(x - this._from[0], y - this._from[1]) >= DRAG_FROM_PX) this._stepBack()
  }

  private _stepBack(): void {
    if (this._hosts.mayStepBack?.() === false || this._hasFocus()) return
    this._stopWaiting()
    if (this._isBack) return
    this._isBack = true
    for (const bar of this._hosts.bars) bar.add_css_class('stepped-back')
  }

  /** Bring the bars back at once. */
  comeBack(): void {
    this._stopWaiting()
    this._from = null
    if (!this._isBack) return
    this._isBack = false
    for (const bar of this._hosts.bars) bar.remove_css_class('stepped-back')
  }

  private _returnSoon(): void {
    this._stopWaiting()
    this._timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, BARS_RETURN_MS, () => {
      this._timeout = 0
      this.comeBack()
      return GLib.SOURCE_REMOVE
    })
  }

  private _stopWaiting(): void {
    if (this._timeout) GLib.source_remove(this._timeout)
    this._timeout = 0
  }
}

function positionOf(event: Gdk.Event): readonly [number, number] {
  const [, x, y] = event.get_position()
  return [x, y]
}
