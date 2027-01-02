import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import type { SignalScope } from '../../utils/signal-scope.ts'
import {
  nearestStep,
  scaleForWish,
  type SheetRoom,
  sheetSteps,
  type SheetWish,
  stepFrom,
  wishOf,
} from './sheet-zoom.geometry.ts'
import { SHEET_TARGET_TILE, type SheetGrid } from './tile-sheet.geometry.ts'
import type { TileSheet } from './tile-sheet.ts'

/** A point of the screen, in the coordinates of `widget`. */
interface Place {
  readonly widget: Gtk.Widget
  readonly x: number
  readonly y: number
}

/** A point of the picture, in its own px. */
type Spot = readonly [x: number, y: number]

/**
 * Near and far on a {@link TileSheet}: two fingers, Ctrl and the wheel, and what the host calls
 * for the keys. The place under the fingers or the pointer stays where it is.
 *
 * `scroller` is the one right around the sheet. Where something further out scrolls up and down,
 * as beside the map, `goesDownOutside` says so, and "all of it" is all of its width.
 *
 * What was chosen lives as long as the widget: one window keeps it from game to game.
 */
export class SheetZoom {
  /** Other sheets in the same scroller, as near or far as this one. */
  beside: readonly TileSheet[] = []
  private _wish: SheetWish = SHEET_TARGET_TILE
  private _pinch: Gtk.GestureZoom | null = null
  private _wheel: Gtk.EventControllerScroll | null = null
  private _pinchedFrom = 1
  /** What was between the fingers when they came down. */
  private _held: Spot | null = null
  private _refit = 0
  private _width = 0

  constructor(
    private readonly _sheet: TileSheet,
    private readonly _scroller: Gtk.ScrolledWindow,
    private readonly _goesDownOutside = false,
  ) {
    _sheet.zoom = this
  }

  /** From `vfunc_map` of the host, whose `signals` end with its `vfunc_unmap`. */
  connect(signals: SignalScope): void {
    this._pinch ??= this._add(new Gtk.GestureZoom())
    this._wheel ??= this._add(
      Gtk.EventControllerScroll.new(Gtk.EventControllerScrollFlags.VERTICAL | Gtk.EventControllerScrollFlags.DISCRETE),
    )
    signals.connect(this._pinch, 'begin', (pinch: Gtk.GestureZoom) => {
      this._pinchedFrom = this._sheet.scale
      const place = this._placeOfFingers(pinch)
      this._held = place && this._spotAt(place)
      // Else the first finger goes on as a tap or a pan.
      pinch.set_state(Gtk.EventSequenceState.CLAIMED)
    })
    signals.connect(this._pinch, 'scale-changed', (pinch: Gtk.GestureZoom, by: number) => {
      const [steps, place] = [this._steps, this._placeOfFingers(pinch)]
      if (steps && place) this._zoomTo(nearestStep(steps, this._pinchedFrom * by), place, this._held)
    })
    signals.connect(this._wheel, 'scroll', (wheel: Gtk.EventControllerScroll, _dx: number, dy: number) => {
      if (!(wheel.get_current_event_state() & Gdk.ModifierType.CONTROL_MASK)) return false
      if (dy !== 0) this._step(dy < 0 ? 1 : -1, this._placeOfPointer(wheel) ?? this._middle())
      return true
    })
    signals.connect(this._scroller.get_hadjustment(), 'notify::page-size', () => this._onRoom())
    this._onRoom()
  }

  /** The factor a sheet opens with. */
  scaleFor(grid: SheetGrid): number {
    return scaleForWish(grid, this._room, this._wish)
  }

  /** One step for a key: around the tile that is picked or that the keys are on, else the middle. */
  step(direction: 1 | -1): void {
    this._step(direction, this._middle())
  }

  /** The size a sheet opens with at first. */
  reset(): void {
    this._wishFor(SHEET_TARGET_TILE)
  }

  showAll(): void {
    this._wishFor('all')
  }

  private _add<T extends Gtk.EventController>(controller: T): T {
    // Before the scroller and the sheet, which would pan and pick.
    controller.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
    this._scroller.add_controller(controller)
    return controller
  }

  /** The scroller and not its viewport: the bars go once all of the sheet is seen. */
  private get _room(): SheetRoom {
    const height = this._goesDownOutside ? Number.POSITIVE_INFINITY : this._scroller.get_height()
    return { width: this._scroller.get_width(), height }
  }

  private get _steps(): readonly number[] | null {
    const { grid } = this._sheet
    return grid && sheetSteps(grid, this._room)
  }

  private _step(direction: 1 | -1, around: Place): void {
    const steps = this._steps
    if (steps) this._zoomTo(stepFrom(steps, this._sheet.scale, direction), around)
  }

  private _wishFor(wish: SheetWish): void {
    this._wish = wish
    const { grid } = this._sheet
    if (grid) this._draw(this.scaleFor(grid), this._middle())
  }

  private _zoomTo(scale: number, around: Place, spot: Spot | null = null): void {
    const { grid } = this._sheet
    if (!grid) return
    if (scale !== this._sheet.scale) this._wish = wishOf(grid, this._room, scale)
    this._draw(scale, around, spot)
  }

  /** Draw the sheet at `scale`, with `spot` at `around`: what is there now, unless fingers hold another one. */
  private _draw(scale: number, around: Place, spot: Spot | null = null): void {
    const held = spot ?? this._spotAt(around)
    this._sheet.scale = scale
    for (const other of this.beside) if (other.grid) other.scale = this.scaleFor(other.grid)
    if (held) this._scrollTo([held[0] * scale, held[1] * scale], around)
  }

  /**
   * What of the picture is seen at `place`. By the size the sheet has on screen and not by its
   * factor: more than one step can come before the next frame, and people mean what they see.
   */
  private _spotAt({ widget, x, y }: Place): Spot | null {
    const { grid } = this._sheet
    const width = this._sheet.get_width()
    const point = pointIn(this._sheet, { widget, x, y })
    if (!grid || !point || width <= 0) return null
    const px = grid.imageWidth / width
    return [point[0] * px, point[1] * px]
  }

  /**
   * Scroll everything around the sheet until its point `to` is at `place`. The range is told to the
   * adjustments before the layout does it, or they would cut off the value and the sheet would jump
   * for one frame.
   */
  private _scrollTo(to: Spot, place: Place): void {
    for (const viewport of viewportsAround(this._sheet)) {
      const scroller = viewport.get_parent()
      const content = viewport.get_child()
      const seen = pointIn(viewport, place)
      const [ok, bounds] = content ? this._sheet.compute_bounds(content) : [false, null]
      if (!(scroller instanceof Gtk.ScrolledWindow) || !seen || !ok || !bounds) continue
      const policies = scroller.get_policy()
      const starts = [bounds.get_x(), bounds.get_y()]
      for (const [i, adj] of [viewport.hadjustment, viewport.vadjustment].entries()) {
        if (!adj || policies[i] === Gtk.PolicyType.NEVER) continue
        const value = Math.max(0, starts[i] + to[i] - seen[i])
        adj.set_upper(Math.max(adj.get_upper(), value + adj.get_page_size()))
        adj.set_value(value)
      }
    }
  }

  /** What a key zooms around, if it can be seen: whoever goes by keys must not lose their tile. */
  private _middle(): Place {
    const widget = this._sheet
    const [left, top, right, bottom] = seenOf(widget)
    const at = widget.rectOfCursor()
    const drawn = widget.grid ? widget.get_width() / (widget.grid.imageWidth * widget.scale) : 1
    const [x, y] = at ? [(at.x + at.width / 2) * drawn, (at.y + at.height / 2) * drawn] : [-1, -1]
    if (x >= left && x <= right && y >= top && y <= bottom) return { widget, x, y }
    return { widget, x: (left + right) / 2, y: (top + bottom) / 2 }
  }

  private _placeOfFingers(pinch: Gtk.GestureZoom): Place | null {
    const [ok, x, y] = pinch.get_bounding_box_center()
    return ok ? { widget: this._scroller, x, y } : null
  }

  private _placeOfPointer(controller: Gtk.EventController): Place | null {
    const native = this._scroller.get_native()
    const [ok, x, y] = controller.get_current_event()?.get_position() ?? [false, 0, 0]
    if (!native || !ok) return null
    const [left, top] = native.get_surface_transform()
    return { widget: native as unknown as Gtk.Widget, x: x - left, y: y - top }
  }

  /**
   * "All of it" is another factor in another room. By the width only: the card of a tile that comes
   * up on a phone takes height, and the sheet must not shrink under the finger that tapped it.
   */
  private _onRoom(): void {
    if (this._wish !== 'all' || this._width === this._scroller.get_width() || this._refit !== 0) return
    // This is told in the middle of a layout, where nothing may ask for another size.
    this._refit = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._refit = 0
      if (this._wish !== 'all' || !this._scroller.get_mapped()) return GLib.SOURCE_REMOVE
      this._width = this._scroller.get_width()
      this._wishFor('all')
      return GLib.SOURCE_REMOVE
    })
  }
}

/** What is seen of `widget`: left, top, right and bottom, in its own coordinates. */
function seenOf(widget: Gtk.Widget): readonly [number, number, number, number] {
  let [left, top, right, bottom] = [0, 0, widget.get_width(), widget.get_height()]
  for (const viewport of viewportsAround(widget)) {
    const [ok, bounds] = viewport.compute_bounds(widget)
    if (!ok) continue
    left = Math.max(left, bounds.get_x())
    top = Math.max(top, bounds.get_y())
    right = Math.min(right, bounds.get_x() + bounds.get_width())
    bottom = Math.min(bottom, bounds.get_y() + bounds.get_height())
  }
  return [left, top, right, bottom]
}

function pointIn(target: Gtk.Widget, { widget, x, y }: Place): Spot | null {
  const point = new Graphene.Point()
  point.init(x, y)
  const [ok, found] = widget.compute_point(target, point)
  return ok ? [found.x, found.y] : null
}

function viewportsAround(widget: Gtk.Widget): Gtk.Viewport[] {
  const found: Gtk.Viewport[] = []
  for (let around = widget.get_parent(); around; around = around.get_parent()) {
    if (around instanceof Gtk.Viewport) found.push(around)
  }
  return found
}
