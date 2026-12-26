/** The widget half of `item-row-new.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS, type ComponentData } from '@pixelrpg/engine'

import type { ComponentRefOptions } from './component-inspector.ts'
import { EntityComponentsEditor } from './entity-components-editor.ts'
import { itemPickerRow } from './item-picker-row.ts'

/** After everything that is done ahead of a frame, and before GTK draws one. */
const BEFORE_A_FRAME = Gdk.PRIORITY_REDRAW - 1

function find<T extends Gtk.Widget>(widget: Gtk.Widget, match: (w: Gtk.Widget) => boolean): T | null {
  if (match(widget)) return widget as T
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find<T>(child, match)
    if (hit) return hit
  }
  return null
}

const settle = () =>
  new Promise<void>((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 50, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })

/** An item thing in a window. Like the app, its host sends the options and the thing again as soon as an item is made. */
export function openItemThing() {
  Adw.init()
  const items = [{ value: 'key', label: 'Key' }]
  const editor = new EntityComponentsEditor()
  const thing = (itemId: string) => ({ id: 'apple', name: 'Apple', components: [{ type: 'item', itemId }] })
  const options = (): ComponentRefOptions => ({
    items: [...items],
    createItem: (name) => {
      items.push({ value: name.toLowerCase(), label: name })
      editor.setRefOptions(options())
      editor.setEntity(thing(''))
      return name.toLowerCase()
    },
  })
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setRefOptions(options())
  editor.setEntity(thing(''))
  const stored: unknown[] = []
  editor.connect('entity-changed', (_e, json) => {
    stored.push((JSON.parse(json).components as ComponentData[])[0].itemId)
  })
  const window = new Adw.Window({ content: editor })
  window.present()
  const row = () => find<Adw.ComboRow>(editor, (w) => w instanceof Adw.ComboRow && w.title === 'Item') as Adw.ComboRow
  const words = () => {
    const model = row().model as Gtk.StringList
    return Array.from({ length: model.get_n_items() }, (_unused, i) => model.get_string(i) ?? '')
  }
  return {
    stored,
    /** Whether the keyboard is on the row, or in it. */
    isFocused: () => {
      const focus = window.get_focus()
      return focus !== null && (focus === row() || focus.is_ancestor(row()))
    },
    shown: () => words()[row().selected],
    /**
     * Choose "New…" in the open list, as a person does, and see whether typing goes into
     * the field before the next frame is drawn: on a slow computer that one takes long.
     */
    async asksForName() {
      row().activate()
      await settle()
      // What the row does itself for a tap in its list.
      const list = find<Gtk.Popover>(row(), (w) => w instanceof Gtk.Popover && w.get_mapped())
      list?.popdown()
      row().set_selected(words().indexOf('New…'))
      const dialog = window.get_visible_dialog() as Adw.AlertDialog
      const field = dialog.extraChild as Gtk.Widget
      let isTyping: boolean | null = null
      field.connect('map', () =>
        GLib.idle_add(BEFORE_A_FRAME, () => {
          isTyping = window.get_focus()?.is_ancestor(field) ?? false
          return GLib.SOURCE_REMOVE
        }),
      )
      for (let i = 0; i < 100 && isTyping === null; i++) await settle()
      dialog.force_close()
      return { wasOpen: list !== null, isTyping }
    },
    async makeNew(name: string) {
      row().set_selected(words().indexOf('New…'))
      await settle()
      const dialog = window.get_visible_dialog() as Adw.AlertDialog
      ;(dialog.extraChild as Gtk.Entry).set_text(name)
      dialog.emit('response', 'create')
      dialog.force_close()
      await settle()
      await settle()
    },
    close: () => window.destroy(),
  }
}

/** What the picture of a row was drawn from, with one item that has one, then after another is picked, and in its list. */
export async function itemPictures() {
  Adw.init()
  const drawn = new Map<unknown, string>()
  const pictureSheet = async (set: string) => ({
    getSprite: (id: number) => ({
      createPaintable: () => {
        const paintable = Gdk.Paintable.new_empty(16, 16)
        drawn.set(paintable, `${set} ${id}`)
        return paintable
      },
    }),
  })
  const items = [
    { value: 'apple', label: 'Apple', picture: { spriteSetId: 'fruits', spriteId: 2 } },
    { value: 'rope', label: 'Rope' },
  ]
  const row = itemPickerRow({ items, pictureSheet } as unknown as ComponentRefOptions, 'apple', 'Item', () => {})
  const list = new Gtk.ListView({ model: new Gtk.NoSelection({ model: row.model }), factory: row.listFactory })
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  box.append(row)
  box.append(list)
  const window = new Adw.Window({ content: box })
  window.present()
  await settle()
  const pictureIn = (widget: Gtk.Widget) =>
    drawn.get(find<Gtk.Image>(widget, (w) => w instanceof Gtk.Image)?.get_paintable()) ?? ''
  const lines: string[] = []
  for (let line = list.get_first_child(); line; line = line.get_next_sibling()) {
    const label = find<Gtk.Label>(line, (w) => w instanceof Gtk.Label)?.label
    const isChosen = line.get_first_child()?.get_last_child()?.opacity === 1
    lines.push(`${label}: ${pictureIn(line)}${isChosen ? ' ✓' : ''}`)
  }
  const first = pictureIn(row)
  row.set_selected(2)
  await settle()
  const next = pictureIn(row)
  window.destroy()
  return { first, next, list: lines }
}
