import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { SignalScope } from '@pixelrpg/gjs'

/** The keys that go from one control to the next. */
const WALKING_KEYS: ReadonlySet<number> = new Set([
  Gdk.KEY_Tab,
  Gdk.KEY_ISO_Left_Tab,
  Gdk.KEY_KP_Tab,
  Gdk.KEY_Up,
  Gdk.KEY_Down,
  Gdk.KEY_Left,
  Gdk.KEY_Right,
])

/** The keyboard moves within the press that sends it on. */
const SAME_PRESS_MS = 100

/**
 * Keep the keyboard out of the messages until somebody walks there with a key.
 *
 * When the widget with the keyboard goes, another page for one, GTK passes the
 * keyboard on, and that can be the cross or the Undo of a message. A space
 * would press it then. And a message does not count its time while it has the
 * keyboard, so it stayed, and the next one waited behind it, until something
 * else took the keyboard: with a map that is slow to come up, 20 s and more.
 */
export function keepFocusOutOfToasts(window: Gtk.Window, page: () => Gtk.Widget | null, signals: SignalScope): void {
  let walkedAt = 0
  let pending = 0
  const walked = (key: number) => {
    if (WALKING_KEYS.has(key)) walkedAt = Date.now()
    return false
  }
  const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
  window.add_controller(keys)
  if (window instanceof Adw.ApplicationWindow) hearInDialogs(window, walked, signals)
  signals.onEnd(() => {
    window.remove_controller(keys)
    if (pending) GLib.source_remove(pending)
    pending = 0
  })
  signals.connect(keys, 'key-pressed', (_keys: Gtk.EventControllerKey, key: number) => walked(key))
  signals.connect(window, 'notify::focus-widget', () => {
    if (Date.now() - walkedAt < SAME_PRESS_MS || pending || !isInToast(window.get_focus())) return
    // Not in the middle of GTK's own way to it.
    pending = GLib.idle_add(GLib.PRIORITY_HIGH, () => {
      pending = 0
      if (isInToast(window.get_focus()) && !(inDialog(window) ?? page())?.child_focus(Gtk.DirectionType.TAB_FORWARD))
        window.set_focus(null)
      return GLib.SOURCE_REMOVE
    })
  })
}

/** The window hears no key while a dialog is open. */
function hearInDialogs(window: Adw.ApplicationWindow, walked: (key: number) => boolean, signals: SignalScope): void {
  const heard = new WeakSet<Adw.Dialog>()
  signals.connect(window, 'notify::visible-dialog', () => {
    const dialog = window.get_visible_dialog()
    if (!dialog || heard.has(dialog)) return
    heard.add(dialog)
    const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    keys.connect('key-pressed', (_keys, key) => walked(key))
    dialog.add_controller(keys)
  })
}

/** What the open dialog shows, beside its messages. */
function inDialog(window: Gtk.Window): Gtk.Widget | null {
  const dialog = window instanceof Adw.ApplicationWindow ? window.get_visible_dialog() : null
  const child = dialog?.get_child()
  return child instanceof Adw.ToastOverlay ? child.get_child() : (child ?? null)
}

/** libadwaita has no type for the widget of a message: it is what an overlay holds beside its child. */
function isInToast(focus: Gtk.Widget | null): boolean {
  for (let at = focus; at; at = at.get_parent()) {
    const around = at.get_parent()
    if (around instanceof Adw.ToastOverlay && around.get_child() !== at) return true
  }
  return false
}
