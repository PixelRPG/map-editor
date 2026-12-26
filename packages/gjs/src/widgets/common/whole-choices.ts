import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'

import { signalsOf } from '../../utils/discard.ts'

/** The narrowest a line gets before a choice goes on below, in characters. */
const LINE_CHARS = 24

/**
 * Let the opened list of `row` say every choice to its end, on two lines where
 * one is too short. libadwaita cuts it there, and on a phone "Your hero walks
 * onto it" and "Your hero walks away from it" are then the same words.
 */
export function wholeChoices<T extends Adw.ComboRow>(row: T): T {
  const ticks = new Map<Gtk.ListItem, Gtk.Image>()
  const tick = (item: Gtk.ListItem, image: Gtk.Image) => image.set_opacity(item.get_position() === row.selected ? 1 : 0)
  const factory = new Gtk.SignalListItemFactory()
  const signals = signalsOf(row)
  signals.connect(factory, 'setup', (_factory: Gtk.SignalListItemFactory, item: Gtk.ListItem) => {
    const box = new Gtk.Box({ spacing: 6 })
    const label = new Gtk.Label({
      xalign: 0,
      hexpand: true,
      wrap: true,
      wrapMode: Pango.WrapMode.WORD_CHAR,
      naturalWrapMode: Gtk.NaturalWrapMode.WORD,
      widthChars: 1,
      maxWidthChars: LINE_CHARS,
    })
    box.append(label)
    box.append(new Gtk.Image({ iconName: 'object-select-symbolic', accessibleRole: Gtk.AccessibleRole.PRESENTATION }))
    item.set_child(box)
  })
  signals.connect(factory, 'bind', (_factory: Gtk.SignalListItemFactory, item: Gtk.ListItem) => {
    const box = item.get_child() as Gtk.Box
    const words = (item.get_item() as Gtk.StringObject).get_string()
    ;(box.get_first_child() as Gtk.Label).set_label(words)
    item.set_accessible_label(words)
    const image = box.get_last_child() as Gtk.Image
    ticks.set(item, image)
    tick(item, image)
  })
  signals.connect(factory, 'unbind', (_factory: Gtk.SignalListItemFactory, item: Gtk.ListItem) => ticks.delete(item))
  signals.connect(row, 'notify::selected', () => {
    for (const [item, image] of ticks) tick(item, image)
  })
  row.set_list_factory(factory)
  return row
}
