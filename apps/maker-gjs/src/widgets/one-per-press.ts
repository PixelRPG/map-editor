import Gtk from '@girs/gtk-4.0'

/**
 * Wrap a shortcut handler so that one press of the key counts once.
 *
 * GTK repeats a held key and runs the shortcut again each time. For a key
 * that means "one step back" that is several steps: an `Esc` held a moment
 * too long would skip a scene and then stop the run it is in. While a key
 * that did something stays down, its repeats are taken and do nothing.
 *
 * `perform` returns whether it did anything; so does the wrapped handler.
 */
export function onePerPress(window: Gtk.Window, keyvals: readonly number[], perform: () => boolean): () => boolean {
  let held = false
  const keys = new Gtk.EventControllerKey()
  // Whoever has the focus, the release has to be heard.
  keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  keys.connect('key-released', (_controller, keyval: number) => {
    if (keyvals.includes(keyval)) held = false
  })
  window.add_controller(keys)
  // A window that lost the focus never hears it.
  window.connect('notify::is-active', () => {
    held = false
  })
  return () => {
    held ||= perform()
    return held
  }
}
