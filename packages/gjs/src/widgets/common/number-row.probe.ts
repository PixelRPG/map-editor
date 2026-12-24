/**
 * The widget half of `number-row.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { calmScale } from './number-row.ts'
import { spinRow } from './preference-rows.ts'

export { hasDisplay } from '../editor/pixel-probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function walk(root: Gtk.Widget, visit: (widget: Gtk.Widget) => void): void {
  visit(root)
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) walk(child, visit)
}

/** Which of GTK's swipe and wheel handlers can still hear events, before and after the row takes the focus. */
export function handlers(): { swipes: boolean[]; wheelAway: boolean[]; wheelFocused: boolean[] } {
  const window = new Adw.ApplicationWindow()
  const row = spinRow('Target Y', 3, { min: 0, max: 99, step: 1 }, () => {})
  const other = new Gtk.Button()
  const box = new Gtk.ListBox()
  box.append(other)
  box.append(row)
  window.set_content(box)
  window.present()
  other.grab_focus()
  settle()

  const swipes: Gtk.EventController[] = []
  const wheels: Gtk.EventController[] = []
  walk(row, (widget) => {
    const list = widget.observe_controllers()
    for (let i = 0; i < list.get_n_items(); i++) {
      const controller = list.get_item(i)
      if (controller instanceof Gtk.GestureSwipe) swipes.push(controller)
      if (controller instanceof Gtk.EventControllerScroll) wheels.push(controller)
    }
  })
  const heard = (all: Gtk.EventController[]) => all.map((c) => c.get_propagation_phase() !== Gtk.PropagationPhase.NONE)

  const wheelAway = heard(wheels)
  row.grab_focus()
  settle()
  const result = { swipes: heard(swipes), wheelAway, wheelFocused: heard(wheels) }
  window.destroy()
  return result
}

/** Whether a slider hears the wheel, before and after it takes the focus. */
export function sliderHandlers(): { wheelAway: boolean[]; wheelFocused: boolean[] } {
  const window = new Adw.ApplicationWindow()
  const scale = calmScale(new Gtk.Scale({ adjustment: new Gtk.Adjustment({ upper: 1 }) }))
  const other = new Gtk.Button()
  const box = new Gtk.ListBox()
  box.append(other)
  box.append(scale)
  window.set_content(box)
  window.present()
  other.grab_focus()
  settle()

  const wheels: Gtk.EventController[] = []
  const list = scale.observe_controllers()
  for (let i = 0; i < list.get_n_items(); i++) {
    const controller = list.get_item(i)
    if (controller instanceof Gtk.EventControllerScroll) wheels.push(controller)
  }
  const heard = () => wheels.map((c) => c.get_propagation_phase() !== Gtk.PropagationPhase.NONE)

  const wheelAway = heard()
  scale.grab_focus()
  settle()
  const result = { wheelAway, wheelFocused: heard() }
  window.destroy()
  return result
}
