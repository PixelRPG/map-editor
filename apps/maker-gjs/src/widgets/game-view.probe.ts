/** The widget half of `game-view.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { GameView } from './game-view.ts'

export { hasDisplay } from './display.probe.ts'

/** Whether opening a section on a phone puts the cursor into a text. */
export function textFocusAfterOpening(section: 'start' | 'about'): boolean {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  try {
    view.inspectorCollapsed = true
    view.openSection(section)
    while (GLib.MainContext.default().iteration(false)) {
      // Let the page take the keyboard, if it wants to.
    }
    return window.get_focus() instanceof Gtk.Text
  } finally {
    window.destroy()
  }
}

/** Tap the name on About; report the section that is open then. */
export function sectionAfterNameTap(): string {
  Adw.init()
  const view = new GameView()
  view.openSection('about')
  view._about_name_row.emit('activated')
  return view.section
}
