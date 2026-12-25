import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { signalsOf } from '../../utils/discard.ts'

/** The number to show once the row is left. */
const LATER = new WeakMap<Adw.SpinRow, () => void>()

/**
 * Make a number row safe to scroll past. Every `Adw.SpinRow` goes through
 * here (`check:number-rows`): GTK's spin button claims a finger swipe on its
 * text and takes the wheel without having the focus, so scrolling a page over
 * it changes the number. Taps on − and +, typing and the keyboard stay, and
 * the wheel works once the row has the focus. A swipe that starts right on the
 * digits still does not scroll, and one on − or + still takes a step: GTK's
 * text and buttons take the press itself.
 */
export function calmNumberRow(row: Adw.SpinRow): Adw.SpinRow {
  const spin = findSpinButton(row)
  if (!spin) return row

  for (let child = spin.get_first_child(); child; child = child.get_next_sibling()) {
    for (const swipe of controllersOf(child, Gtk.GestureSwipe)) {
      swipe.set_propagation_phase(Gtk.PropagationPhase.NONE)
    }
  }

  wheelOnlyWithFocus(spin)

  // Here and not in `followNumber`: a controller added while the cursor is
  // already in the row never hears that it leaves.
  const focus = new Gtk.EventControllerFocus()
  signalsOf(row).connect(focus, 'leave', () => {
    LATER.get(row)?.()
    LATER.delete(row)
  })
  row.add_controller(focus)
  return row
}

/**
 * The same for a slider: a wheel that scrolls the page past it must not move
 * it (`check:number-rows`). A click or Tab gives it the focus, and then the
 * wheel is its own again.
 */
export function calmScale(scale: Gtk.Scale): Gtk.Scale {
  wheelOnlyWithFocus(scale)
  return scale
}

/** Without the focus the wheel goes on to whatever scrolls around `widget`. */
function wheelOnlyWithFocus(widget: Gtk.Widget): void {
  const wheels = controllersOf(widget, Gtk.EventControllerScroll)
  const focus = new Gtk.EventControllerFocus()
  const followFocus = () => {
    const phase = focus.containsFocus ? Gtk.PropagationPhase.BUBBLE : Gtk.PropagationPhase.NONE
    for (const wheel of wheels) wheel.set_propagation_phase(phase)
  }
  signalsOf(widget).connect(focus, 'notify::contains-focus', followFocus)
  widget.add_controller(focus)
  followFocus()
}

/**
 * Show a number the project has. While the cursor is in the row, that waits
 * until it is left, and is dropped when another number was put in by then.
 * `show` puts it in, without telling anybody. The row must be calm
 * (`calmNumberRow`).
 */
export function followNumber(row: Adw.SpinRow, show: () => void): void {
  const focus = row.get_root()?.get_focus()
  if (!focus?.is_ancestor(row)) {
    LATER.delete(row)
    show()
    return
  }
  const before = row.get_value()
  LATER.set(row, () => {
    row.update()
    if (row.get_value() === before) show()
  })
}

function findSpinButton(root: Gtk.Widget): Gtk.SpinButton | null {
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    if (child instanceof Gtk.SpinButton) return child
    const found = findSpinButton(child)
    if (found) return found
  }
  return null
}

function controllersOf<T extends Gtk.EventController>(widget: Gtk.Widget, type: new (...args: never[]) => T): T[] {
  const list = widget.observe_controllers()
  const found: T[] = []
  for (let i = 0; i < list.get_n_items(); i++) {
    const controller = list.get_item(i)
    if (controller instanceof type) found.push(controller)
  }
  return found
}
