/**
 * Puts the screen back after each spec. Its settings and styles hold for the whole
 * process, and a probe that puts the style of the app there and leaves it makes
 * whoever comes next measure something else: a question of who is in which part.
 * The same goes for the last press: after a finger no field takes the focus by itself.
 */
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { lastPressWasFinger, noteInput } from '../packages/gjs/src/utils/input-kind.ts'

const SETTINGS = ['gtk_font_name', 'gtk_xft_dpi', 'gtk_enable_animations', 'gtk_decoration_layout']
const styles = new Set()

// Nobody can ask a display which styles it has.
const { add_provider_for_display: add } = Gtk.StyleContext
Gtk.StyleContext.add_provider_for_display = (display, style, priority) => {
  styles.add(style)
  add.call(Gtk.StyleContext, display, style, priority)
}

/** Notes how the screen is; what it answers with puts it back. Nothing where there is no screen. */
export function noteScreen() {
  const display = Gtk.init_check() ? Gdk.Display.get_default() : null
  if (!display) return () => {}
  const settings = Gtk.Settings.get_for_display(display)
  const before = SETTINGS.map((name) => [name, settings[name]])
  const finger = lastPressWasFinger()
  return () => {
    noteInput(finger)
    for (const [name, value] of before) if (settings[name] !== value) settings[name] = value
    for (const style of styles) Gtk.StyleContext.remove_provider_for_display(display, style)
    styles.clear()
  }
}
