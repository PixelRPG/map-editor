import Gtk from '@girs/gtk-4.0'

/** Show `page` from its beginning: it still stands where the one shown in it before was scrolled to. */
export function scrollToTop(page: Gtk.Widget): void {
  if (page instanceof Gtk.ScrolledWindow) {
    page.get_vadjustment().set_value(0)
    return
  }
  for (let child = page.get_first_child(); child; child = child.get_next_sibling()) scrollToTop(child)
}
