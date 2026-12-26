import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SignalScope } from '@pixelrpg/gjs'
import Graphene from '@girs/graphene-1.0'

const SEE_THROUGH = 'see-through'

export interface MapMessagesContext {
  /** The page with the map is open. */
  isOnMap(): boolean
  /** What one paints on. */
  canvas(): Gtk.Widget | null
  /** The map on it. */
  mapId(): string | null
  /** How much of it the sheet of a phone covers. */
  sheet(): 'peek' | 'half' | 'full'
}

/**
 * Messages while the map is open. A stroke that goes over one reaches the map,
 * and the message turns pale so one sees what is painted; only its buttons are
 * for the hand. What comes after a stroke at the bottom is said at the top, and
 * what waits there for an answer goes there, too.
 *
 * GTK can take a widget out of the way of the pointer only with its buttons.
 * So the whole toast is out of the way, and the presses on its buttons are
 * heard here, on the way down to the map.
 */
export class MapMessages {
  private _pressed: Gtk.Button | null = null
  /** By map: a door asks for a place on another one, and the message is about the door. */
  private readonly _lastPutY = new Map<string | null, number>()

  /** `overlays` from the outermost one, which holds the others, to `top`, the one in the upper half. */
  constructor(
    private readonly overlays: readonly Adw.ToastOverlay[],
    private readonly top: Adw.ToastOverlay,
    private readonly ctx: MapMessagesContext,
    /** Somebody painted where a message at the usual place would lie. */
    private readonly onPaintedLow: () => void = () => {},
  ) {
    const drag = new Gtk.GestureDrag({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    drag.connect('drag-begin', (_g, x, y) => this._begin(drag, x, y))
    drag.connect('drag-update', (_g, dx, dy) => {
      const [, x, y] = drag.get_start_point()
      if (!this._pressed) this._over(x + dx, y + dy)
    })
    drag.connect('drag-end', (_g, dx, dy) => {
      const [, x, y] = drag.get_start_point()
      this._end(x + dx, y + dy)
    })
    drag.connect('cancel', () => this._letGo())
    this.overlays[0].add_controller(drag)
  }

  /** While the window is on screen. */
  follow(signals: SignalScope): void {
    for (const overlay of this._all) {
      const children = overlay.observe_children()
      signals.connect(children, 'items-changed', () => this.sync())
    }
    this.sync()
  }

  /** Another page, or another toast. */
  sync(): void {
    const isOnMap = this.ctx.isOnMap()
    if (!isOnMap) this._lastPutY.clear()
    for (const overlay of this._all) {
      for (const toast of toastsIn(overlay)) {
        toast.set_can_target(!isOnMap)
        if (!isOnMap) toast.remove_css_class(SEE_THROUGH)
      }
    }
  }

  /**
   * Where the next message covers nothing that was just painted, nor the tabs of the
   * sheet that is half open; `null` for the usual place. A sheet over all of the map
   * has its tabs at the top.
   */
  get place(): Adw.ToastOverlay | null {
    const sheet = this.ctx.isOnMap() ? this.ctx.sheet() : 'peek'
    if (sheet !== 'peek') return sheet === 'half' ? this.top : null
    const y = this.ctx.isOnMap() ? this._lastPutY.get(this.ctx.mapId()) : undefined
    return y !== undefined && y > this.overlays[0].get_height() / 2 ? this.top : null
  }

  /** Where a message that asks for a tap on the map leaves room for it. */
  get placeBesideMap(): Adw.ToastOverlay | null {
    return this.ctx.isOnMap() && this.ctx.sheet() !== 'full' ? this.top : this.place
  }

  private get _all(): Adw.ToastOverlay[] {
    return [...this.overlays, this.top]
  }

  /** The toasts the pointer passes by. The top one is always out of the way, whatever page is open. */
  private _passed(): Gtk.Widget[] {
    return (this.ctx.isOnMap() ? this._all : [this.top]).flatMap(toastsIn)
  }

  private _begin(drag: Gtk.GestureDrag, x: number, y: number): void {
    const button = this._passed()
      .flatMap(buttonsIn)
      .find((one) => this._isIn(one, x, y))
    if (!button) {
      this._over(x, y)
      return
    }
    drag.set_state(Gtk.EventSequenceState.CLAIMED)
    this._pressed = button
    button.set_state_flags(Gtk.StateFlags.ACTIVE, false)
  }

  private _over(x: number, y: number): void {
    const canvas = this.ctx.canvas()
    if (!canvas || !this.ctx.isOnMap()) return
    const below = this.overlays[0].pick(x, y, Gtk.PickFlags.DEFAULT)
    if (below !== canvas && !below?.is_ancestor(canvas)) return
    this._lastPutY.set(this.ctx.mapId(), y)
    for (const toast of this._passed()) if (this._isIn(toast, x, y)) toast.add_css_class(SEE_THROUGH)
  }

  private _end(x: number, y: number): void {
    const button = this._pressed
    this._letGo()
    if (button?.get_mapped() && this._isIn(button, x, y)) button.emit('clicked')
    if (!button && this.place) this.onPaintedLow()
  }

  private _letGo(): void {
    this._pressed?.unset_state_flags(Gtk.StateFlags.ACTIVE)
    this._pressed = null
  }

  private _isIn(widget: Gtk.Widget, x: number, y: number): boolean {
    const [ok, bounds] = widget.compute_bounds(this.overlays[0])
    return ok && bounds.contains_point(new Graphene.Point({ x, y }))
  }
}

function toastsIn(overlay: Adw.ToastOverlay): Gtk.Widget[] {
  const toasts: Gtk.Widget[] = []
  for (let child = overlay.get_first_child(); child; child = child.get_next_sibling()) {
    if (child !== overlay.get_child()) toasts.push(child)
  }
  return toasts
}

function buttonsIn(widget: Gtk.Widget): Gtk.Button[] {
  if (widget instanceof Gtk.Button) return widget.get_mapped() && widget.get_sensitive() ? [widget] : []
  const buttons: Gtk.Button[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) buttons.push(...buttonsIn(child))
  return buttons
}
