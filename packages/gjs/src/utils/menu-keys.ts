import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/**
 * A copy of `model` that names no keys beside its entries, for somebody who
 * has none. GTK shows the shortcut of an entry's action by itself; an empty
 * one of the entry's own takes its place. The shortcuts go on working.
 */
export function withoutKeys(model: Gio.MenuModel): Gio.Menu {
  const copy = new Gio.Menu()
  for (let i = 0; i < model.get_n_items(); i++) {
    const item = Gio.MenuItem.new_from_model(model, i)
    if (model.get_item_attribute_value(i, Gio.MENU_ATTRIBUTE_ACTION, null)) {
      item.set_attribute_value('accel', GLib.Variant.new_string(''))
    }
    for (const link of [Gio.MENU_LINK_SECTION, Gio.MENU_LINK_SUBMENU]) {
      const inner = model.get_item_link(i, link)
      if (inner) item.set_link(link, withoutKeys(inner))
    }
    copy.append_item(item)
  }
  return copy
}
