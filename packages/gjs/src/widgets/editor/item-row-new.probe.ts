/** The widget half of `item-row-new.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS, type ComponentData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { noteInput } from '../../utils/input-kind.ts'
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

function rowsIn(widget: Gtk.Widget): Adw.ActionRow[] {
  if (widget instanceof Adw.ActionRow) return [widget]
  const found: Adw.ActionRow[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...rowsIn(child))
  return found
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
  const row = () =>
    find<Adw.ActionRow>(editor, (w) => w instanceof Adw.ActionRow && w.title === 'Item') as Adw.ActionRow
  /** Open the list and tap "New…"; the dialog that asks is not drawn yet. */
  const tapNew = async () => {
    row().activate()
    await settle()
    const list = window.get_visible_dialog() as Adw.Dialog
    find<Adw.ActionRow>(list, (w) => w instanceof Adw.ActionRow && w.title === 'New…')?.activate()
    return window.get_visible_dialog() as Adw.AlertDialog
  }
  /** Whether the keyboard is on the row, or in it. */
  const isFocused = () => {
    const focus = window.get_focus()
    return focus !== null && (focus === row() || focus.is_ancestor(row()))
  }
  return {
    stored,
    isFocused,
    shown: () => row().subtitle,
    /**
     * Choose "New…" in the open list, as a person does, and see whether typing goes into
     * the field before the next frame is drawn: on a slow computer that one takes long.
     */
    async asksForName() {
      const dialog = await tapNew()
      const field = dialog.extraChild as Gtk.Widget
      let isTyping: boolean | null = null
      field.connect('map', () =>
        GLib.idle_add(BEFORE_A_FRAME, () => {
          isTyping = window.get_focus()?.is_ancestor(field) ?? false
          return GLib.SOURCE_REMOVE
        }),
      )
      await until(() => isTyping !== null)
      dialog.force_close()
      return isTyping
    },
    async makeNew(name: string) {
      const dialog = await tapNew()
      await settle()
      await settle()
      ;(dialog.extraChild as Gtk.Entry).set_text(name)
      dialog.emit('response', 'create')
      dialog.force_close()
      await until(() => stored.length > 0 && isFocused())
      // Whether it is stored once more, or the focus goes on.
      for (let i = 0; i < 8; i += 1) await settle()
    },
    close: () => window.destroy(),
  }
}

/** Texts speak of a click from here on. */
export const useMouse = () => noteInput(false)

/** Three cells of a town: a fish, coins and a wall. */
const TOWN = {
  data: {
    id: 'town',
    columns: 3,
    sprites: [['fish'], ['coin'], ['wall']].map((tags, i) => ({ id: i + 1, col: i, row: 0, tags })),
  },
  getSprite: () => null,
}

/** "New…" on the page of a thing from `template`: what is said while `names` are typed, then what is made after a click on the last of the few pictures if `picks`. */
export async function newWithPicture(template: string, names: readonly string[], picks = false) {
  Adw.init()
  const editor = new EntityComponentsEditor()
  const made: unknown[] = []
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setRefOptions({
    items: [{ value: 'net', label: 'Net', picture: { spriteSetId: 'town', spriteId: 3 } }],
    spriteSets: [{ value: 'town', label: 'Town' }],
    pictureSheet: async () => TOWN as never,
    createItem: (name, look) => {
      made.push([name, look?.picture?.spriteId, look?.isWeapon])
      return null
    },
  })
  editor.setEntity({ id: 'a', name: 'A', components: [{ type: 'item', itemId: '' }], editorData: { template } })
  const window = new Adw.Window({ content: editor })
  window.present()
  find<Adw.ActionRow>(editor, (w) => w instanceof Adw.ActionRow && w.title === 'Item')?.activate()
  await settle()
  rowsIn(window.get_visible_dialog() as Adw.Dialog)[0]?.activate()
  const dialog = window.get_visible_dialog() as Adw.AlertDialog
  const entry = find<Gtk.Entry>(dialog, (w) => w instanceof Gtk.Entry) as Gtk.Entry
  const flow = find<Gtk.FlowBox>(dialog, (w) => w instanceof Gtk.FlowBox) as Gtk.FlowBox
  const said: unknown[] = []
  for (const name of names) {
    entry.set_text(name)
    await settle()
    const few = flow.get_parent()?.visible && flow.visible
    said.push([rowsIn(dialog)[0]?.subtitle, few])
  }
  const button = flow.get_child_at_index(1)?.get_child()
  if (picks && button instanceof Gtk.Button) button.emit('clicked')
  await settle()
  const { heading } = dialog
  dialog.emit('response', 'create')
  dialog.force_close()
  await settle()
  window.destroy()
  return { heading, said, made }
}

/** What the picture of a row was drawn from, with one item that has one, then after another is picked, and in its list. */
export async function itemPictures() {
  Adw.init()
  const drawn = new Map<unknown, string>()
  const pictureSheet = (async (set: string) => ({
    getSprite: (id: number) => ({
      createPaintable: () => {
        const paintable = Gdk.Paintable.new_empty(16, 16)
        drawn.set(paintable, `${set} ${id}`)
        return paintable
      },
    }),
  })) as unknown as ComponentRefOptions['pictureSheet']
  const items = [
    { value: 'apple', label: 'Apple', picture: { spriteSetId: 'fruits', spriteId: 2 } },
    { value: 'rope', label: 'Rope' },
  ]
  const row = itemPickerRow({ items, pictureSheet, createItem: () => null }, 'apple', 'Item', () => {})
  const window = new Adw.Window({ content: new Adw.Bin({ child: row }) })
  window.present()
  await settle()
  const pictureIn = (widget: Gtk.Widget) =>
    drawn.get(find<Gtk.Image>(widget, (w) => w instanceof Gtk.Image)?.get_paintable()) ?? ''
  const first = pictureIn(row)
  row.activate()
  await settle()
  const list = window.get_visible_dialog() as Adw.Dialog
  const lines = rowsIn(list).map((line) => {
    const tick = find<Gtk.Image>(line, (w) => w instanceof Gtk.Image && w.iconName === 'object-select-symbolic')
    return `${line.title}: ${pictureIn(line)}${tick?.visible ? ' ✓' : ''}`
  })
  rowsIn(list)[2]?.activate()
  await settle()
  const next = pictureIn(row)
  window.destroy()
  return { first, next, list: lines }
}

/** The rows of a long list, before and after somebody typed "ro". */
export async function searchItems() {
  Adw.init()
  const items = [...Array(20).keys()].map((n) => ({ value: `i${n}`, label: n === 17 ? 'Rope' : `Thing ${n}` }))
  const picked: string[] = []
  const row = itemPickerRow({ items, createItem: () => null }, '', 'Item', (id) => picked.push(id))
  const window = new Adw.Window({ content: new Adw.Bin({ child: row }) })
  window.present()
  row.activate()
  await settle()
  const list = window.get_visible_dialog() as Adw.Dialog
  const shown = () =>
    rowsIn(list)
      .filter((line) => line.visible)
      .map((line) => line.title)
  const all = shown().length
  const entry = find<Gtk.SearchEntry>(list, (w) => w instanceof Gtk.SearchEntry)
  entry?.set_text('ro')
  await settle()
  const found = shown()
  entry?.emit('activate')
  window.destroy()
  return { all, found, picked }
}

/** What the page of a person in an apron says under "Wears and holds", and where its button leads. */
export async function wearsAndHolds() {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setRefOptions({
    items: [
      { value: 'apron', label: 'Apron', slot: 'body', drawnFor: ['granny'] },
      { value: 'cape', label: 'Cape', slot: 'body', drawnFor: ['mayor'] },
      { value: 'spoon', label: 'Spoon', slot: 'hand' },
      { value: 'key', label: 'Key' },
    ],
    createItem: () => null,
  })
  const wear = (body: string) =>
    editor.setEntity({
      id: 'granny',
      name: 'Granny',
      components: [
        { type: 'visual', spriteSetId: 'granny', spriteId: 0 },
        { type: 'outfit', body },
      ],
    })
  const window = new Adw.Window({ content: editor })
  window.present()
  const group = () =>
    find<Adw.PreferencesGroup>(
      editor,
      (w) => w instanceof Adw.PreferencesGroup && w.title === 'Wears and holds',
    ) as Adw.PreferencesGroup
  const said = () => rowsIn(group()).map(({ title, subtitle }) => `${title}: ${subtitle}`)
  const button = () =>
    find<Gtk.Button>(group(), (w) => w instanceof Gtk.Button && w.visible && w.get_action_name() === 'win.edit-item')
  const seen = []
  for (const body of ['apron', 'cape']) {
    wear(body)
    await settle()
    seen.push({ said: said(), leadsTo: button()?.get_action_target_value()?.unpack() ?? null })
  }
  const about = group().description
  rowsIn(group())[0]?.activate()
  await settle()
  const forTheHand = rowsIn(window.get_visible_dialog() as Adw.Dialog).map(({ title }) => title)
  window.destroy()
  return { about, seen, forTheHand }
}
