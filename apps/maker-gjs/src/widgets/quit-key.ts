import type Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

/**
 * Ctrl+Q while a dialog is open: the window hears no key then, not even its
 * shortcuts, and the menu says that this one always works. So every dialog
 * listens for it.
 */
export function quitOverDialogs(window: Adw.ApplicationWindow, quit: () => void): void {
  const listening = new WeakSet<Adw.Dialog>()
  window.connect('notify::visible-dialog', () => {
    const dialog = window.visibleDialog
    if (!dialog || listening.has(dialog)) return
    listening.add(dialog)
    const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    keys.connect('key-pressed', (_keys: Gtk.EventControllerKey, key: number, _code: number, state: number) => {
      const held = state & Gtk.accelerator_get_default_mod_mask()
      if (key !== Gdk.KEY_q || held !== Gdk.ModifierType.CONTROL_MASK) return false
      quit()
      return true
    })
    dialog.add_controller(keys)
  })
}
