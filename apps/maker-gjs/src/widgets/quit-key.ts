import type Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

/**
 * Ctrl+Q while a dialog is open: the dialog keeps the shortcuts of the window
 * from working, and the menu says that this one always does.
 */
export function quitOverDialogs(window: Adw.ApplicationWindow, quit: () => void): void {
  const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
  keys.connect('key-pressed', (_keys: Gtk.EventControllerKey, key: number, _code: number, state: number) => {
    const held = state & Gtk.accelerator_get_default_mod_mask()
    if (key !== Gdk.KEY_q || held !== Gdk.ModifierType.CONTROL_MASK || !window.visibleDialog) return false
    quit()
    return true
  })
  window.add_controller(keys)
}
