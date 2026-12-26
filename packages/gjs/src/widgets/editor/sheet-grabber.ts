import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'

/**
 * The handle of the phone's bottom sheet. A class of its own for the keyboard:
 * a plain `Gtk.Box` only ever offers its children to Tab, never itself.
 */
export class SheetGrabber extends Gtk.Box {
  static {
    GObject.registerClass({ GTypeName: 'PixelRpgSheetGrabber' }, SheetGrabber)
  }

  constructor(params: Partial<Gtk.Box.ConstructorProps> = {}) {
    super(params)
    this.set_focusable(true)
    this.accessibleRole = Gtk.AccessibleRole.BUTTON
  }

  vfunc_focus(_direction: Gtk.DirectionType): boolean {
    return !this.is_focus() && this.grab_focus()
  }
}
