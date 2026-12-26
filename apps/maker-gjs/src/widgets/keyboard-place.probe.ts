/** The widget half of `keyboard-place.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { keepKeyboardPlace } from './keyboard-place.ts'

export { hasDisplay } from './display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

type Place = 'on the page' | 'in a panel' | 'in a field'

/**
 * The focus goes to something that is not shown, as when a panel closes over it.
 * `last` is where the last key was pressed, or nothing for a mouse. Answers who has it then.
 */
export function afterItWasHidden(last: Place | 'nowhere', running = false): string {
  const window = new Adw.ApplicationWindow()
  const [home, before, field, panel] = [new Gtk.Button(), new Gtk.Button(), new Gtk.Entry(), new Gtk.Button()]
  const page = new Gtk.Box()
  for (const child of [home, before, field]) page.append(child)
  const box = new Gtk.Box()
  box.append(page)
  box.append(panel)
  window.set_content(box)
  keepKeyboardPlace(window, { page: () => page, home: () => home, running: () => running })
  window.present()

  const from = { 'on the page': before, 'in a panel': panel, 'in a field': field, nowhere: before }[last]
  from.grab_focus()
  settle()
  if (last !== 'nowhere') {
    const controllers = window.observe_controllers()
    for (let i = 0; i < controllers.get_n_items(); i++) {
      const controller = controllers.get_item(i)
      if (controller instanceof Gtk.EventControllerKey) controller.emit('key-pressed', Gdk.KEY_Return, 0, 0)
    }
  }
  // A closed sheet keeps its place in the tree, and with it the focus; a panel loses both.
  if (last === 'in a panel') {
    panel.set_visible(false)
    // GTK does this with the next frame, which a test may not get.
    window.set_focus(null)
  } else {
    panel.set_child_visible(false)
    settle()
    panel.grab_focus()
  }
  const taken = last === 'in a panel' || (window.get_focus() === panel && !panel.get_mapped())
  settle()
  const focus = window.get_focus()
  const names = new Map<Gtk.Widget | null, string>([
    [null, 'nobody'],
    [home, 'home'],
    [before, 'before'],
    [panel, 'hidden'],
  ])
  window.destroy()
  return taken ? (names.get(focus) ?? 'another') : 'was never hidden'
}
