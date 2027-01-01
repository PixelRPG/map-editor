/** The widget half of `shop-stock.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { EntityDefinition } from '@pixelrpg/engine'

import { finishTyping } from '../common/project-field.ts'
import type { EditToUndo } from './component-inspector.ts'
import { ShopStockEditor } from './shop-stock-editor.ts'
import { landsAt, letGoOver, takeRow } from './row-drag.probe.ts'
import type { ShopChoice } from './shop-stock.model.ts'

export { hasDisplay } from './pixel-probe.ts'

function* within(widget: Gtk.Widget): Iterable<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

const isGreeting = (widget: Gtk.Widget): widget is Adw.EntryRow =>
  widget instanceof Adw.EntryRow && widget.title === 'Greeting'

const isTake = (widget: Gtk.Widget): widget is Adw.ButtonRow =>
  widget instanceof Adw.ButtonRow && widget.title.startsWith('Take')

/** The editor of Mia's shop, who sells `stock`, in a game with `shops`. */
export function openShop(shops: readonly ShopChoice[], stock: object[] = [{ itemId: 'apple' }]) {
  Adw.init()
  const editor = new ShopStockEditor()
  const window = new Adw.Window({ content: editor, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  let all = shops
  let mia: EntityDefinition = {
    id: 'mia',
    name: 'Mia',
    components: [{ type: 'shop', stock }],
  }
  const edits: EditToUndo[] = []
  const items = ['Apple', 'Rope', 'Lamp'].map((label) => ({ value: label.toLowerCase(), label }))
  const options = { items, shops: () => all, onEditToUndo: (edit: EditToUndo) => edits.push(edit) }
  editor.setOwner('mia')
  editor.setRefOptions(options)
  const show = () => editor.setData(mia.components[0])
  show()
  let changes = 0
  editor.connect('data-changed', (_editor, json) => {
    changes++
    mia = { ...mia, components: [JSON.parse(json)] }
    show()
  })
  const button = () => [...within(editor)].find(isTake)
  const rowsOfList = () => {
    const dialog = window.get_visible_dialog()
    return dialog ? [...within(dialog)].filter((widget) => widget instanceof Adw.ActionRow) : []
  }
  const goods = (name: string) => {
    const row = [...within(editor)].find((one) => one instanceof Adw.ExpanderRow && one.title === name)
    if (!row) throw new Error(`“${name}” is not for sale`)
    return row as Adw.ExpanderRow
  }
  return {
    drag: (name: string) => takeRow(goods(name)),
    landsAt: (name: string) => landsAt(goods(name)),
    letGoOver: (name: string) => letGoOver(goods(name)),
    open: (name: string) => goods(name).set_expanded(true),
    isOpen: (name: string) => goods(name).expanded,
    offers: () => button()?.visible ?? false,
    /** What the list says; it stays open. */
    list: () => {
      button()?.emit('activated')
      return rowsOfList().map((row) => `${row.title} | ${row.subtitle}`)
    },
    take: (name: string) =>
      rowsOfList()
        .find((row) => row.title === name)
        ?.emit('activated'),
    greeting: () => [...within(editor)].find(isGreeting)?.text,
    /** Type the greeting and leave it. */
    greet: (words: string) => {
      ;[...within(editor)].find(isGreeting)?.set_text(words)
      finishTyping(editor)
    },
    data: () => mia.components[0],
    stock: () => (mia.components[0] as unknown as { stock: object[] }).stock,
    changes: () => changes,
    setShops: (now: readonly ShopChoice[]) => {
      all = now
      editor.setRefOptions({ ...options })
    },
    offer: () => edits.at(-1)?.words,
    canUndo: () => edits.at(-1)?.canUndo(mia),
    undo: () => {
      mia = edits.at(-1)?.undo(mia) ?? mia
      show()
    },
    close: () => window.destroy(),
  }
}
