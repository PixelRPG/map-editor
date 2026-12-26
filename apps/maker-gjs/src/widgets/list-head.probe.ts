/** The widget half of `list-head.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CharacterDefinition, EntityDefinition } from '@pixelrpg/engine'
import type { SampleScene } from '@pixelrpg/gjs'

import { type ListMemory, ListOrder, type OrderedList } from '../services/list-order.ts'
import { CastView } from './cast-view.ts'
import type { ListHead } from './list-head.ts'
import { ObjectsView } from './objects-view.ts'
import { MapSidebar } from './world/map-sidebar.ts'

export { hasDisplay } from './display.probe.ts'

const settle = () => {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 400 && context.iteration(false); i++);
}

const nameOf = (i: number) => ['Pond', 'Cave', 'Alley'][i] ?? `Shed ${20 - i}`

const figure = (id: string, name: string) =>
  ({ id, name, spriteSetId: '', animations: [] }) as unknown as CharacterDefinition
const thing = (id: string, name: string) => ({ id, name, components: [] }) as unknown as EntityDefinition
const map = (id: string, name: string): SampleScene => ({ id, name, rows: ['..'], x: 0, y: 0, tilePx: 4, events: 0 })

interface Page {
  readonly view: Gtk.Widget & { readonly head: ListHead }
  fill(count: number): void
}

const all = <T>(count: number, make: (id: string, name: string) => T) =>
  Array.from({ length: count }, (_none, i) => make(`${i}`, nameOf(i)))

const PAGES: Record<OrderedList, () => Page> = {
  maps() {
    const view = new MapSidebar()
    return { view, fill: (count) => view.setWorld(all(count, map), [], null, '0') }
  },
  people() {
    const view = new CastView()
    return { view, fill: (count) => view.setCharacters(all(count, figure), new Map()) }
  },
  things() {
    const view = new ObjectsView()
    return { view, fill: (count) => view.setObjects(all(count, thing)) }
  },
}

function* below(widget: Gtk.Widget): Generator<Gtk.Widget> {
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    yield child
    yield* below(child)
  }
}

/** The first three names each long list shows, for each order, after its `Cave` was opened; and with a word looked for. */
export function longLists(count: number) {
  Adw.init()
  return Object.entries(PAGES).map(([list, make]) => {
    const { view, fill } = make()
    let chosen = ListOrder.Made
    const used: string[] = []
    const memory: ListMemory = {
      orderOf: () => chosen,
      setOrder(_list, order) {
        chosen = order
      },
      usedIn: () => [...used],
      use: (_list, id) => void used.unshift(id),
    }
    view.head.memory = memory
    fill(count)
    const window = new Adw.Window({ content: view, defaultWidth: 360, defaultHeight: 640 })
    window.present()
    settle()
    const names = new Set(all(count, (_id, name) => name))
    const listed = () =>
      [...below(view)]
        .flatMap((row) => (row instanceof Gtk.Label && row.get_mapped() ? [row.get_text()] : []))
        .filter((title) => names.has(title))
        .slice(0, 3)
        .join(', ')
    const pick = (order: ListOrder) => {
      view.head.activate_action('order.by', GLib.Variant.new_string(order))
      settle()
      return listed()
    }
    const made = listed()
    const hasHead = view.head.get_mapped()
    used.unshift('1')
    const answer = { list, hasHead, made, byName: pick(ListOrder.Name), used: pick(ListOrder.Used), found: '' }
    const entry = [...below(view.head)].find((child) => child instanceof Gtk.SearchEntry)
    if (entry instanceof Gtk.SearchEntry) entry.set_text('alley')
    settle()
    answer.found = listed()
    window.destroy()
    return answer
  })
}
