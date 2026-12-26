/** The widget half of `whole-choices.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { comboRow } from './preference-rows.ts'

function all<T extends Gtk.Widget>(widget: Gtk.Widget, kind: new () => T, found: T[] = []): T[] {
  if (widget instanceof kind) found.push(widget)
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) all(child, kind, found)
  return found
}

const settle = (ms = 400) =>
  new Promise<void>((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })

/** A choice between `labels` in a window as wide as a phone, its list open: what one reads there. */
export async function openChoice(title: string, labels: readonly string[], selected: number) {
  Adw.init()
  const row = comboRow(
    title,
    labels.map((label) => ({ value: label, label })),
    labels[selected],
    () => {},
  )
  const group = new Adw.PreferencesGroup()
  group.add(row)
  const window = new Adw.Window({ content: group, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  await until(() => row.get_mapped() && row.get_width() > 0)
  row.emit('activate')
  const popover = all(row, Gtk.Popover)[0]
  const shown = () => all(popover, Gtk.Label).filter((label) => label.get_mapped() && label.get_width() > 0)
  await until(() => shown().length >= labels.length)
  // The list may still take its last width.
  await settle()
  const words = shown()
  const read = {
    listed: words.map((label) => label.label),
    cut: words.filter((label) => label.get_layout().is_ellipsized()).map((label) => label.label),
    ticked: all(popover, Gtk.Image)
      .filter((image) => image.iconName === 'object-select-symbolic' && image.get_opacity() > 0)
      .map((image) => (image.get_prev_sibling() as Gtk.Label).label),
    /** What stands under the title of the closed row. */
    under: row.subtitle,
    fits: popover.get_width() <= 360,
  }
  window.destroy()
  return read
}
