import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

/** Keeps the screen on while people play together: somebody else may be the one who presses. */
export class StayAwake {
  /** What the desktop gave us for it; 0 = nothing. */
  private cookie = 0

  constructor(private readonly window: () => Gtk.Window) {}

  set(isNeeded: boolean): void {
    const app = this.window().get_application()
    if (!app || isNeeded === this.cookie > 0) return
    if (isNeeded) this.cookie = app.inhibit(this.window(), Gtk.ApplicationInhibitFlags.IDLE, _('Playing together'))
    else {
      app.uninhibit(this.cookie)
      this.cookie = 0
    }
  }
}
