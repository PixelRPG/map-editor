/** A desktop that is not the one of whoever runs the tests. */

import type Gtk from '@girs/gtk-4.0'

/**
 * A desktop whose windows have three buttons, not GNOME's one. The app takes some of them away and
 * hands back what the desktop says, so that answer is ours here. Returns the way back.
 */
export function threeWindowButtons(settings: Gtk.Settings): () => void {
  const say = (): void => {
    settings.gtk_decoration_layout = ':minimize,maximize,close'
  }
  const real = settings.reset_property
  settings.reset_property = say
  say()
  return () => {
    settings.reset_property = real
    settings.reset_property('gtk-decoration-layout')
  }
}
