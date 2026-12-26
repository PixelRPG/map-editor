/** The widget half of `library-pages.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS, type CharacterDefinition, type EntityDefinition } from '@pixelrpg/engine'

import { CastDetailPane } from './cast/cast-detail-pane.ts'
import { CastView } from './cast-view.ts'
import { ObjectDetailPane } from './objects/object-detail-pane.ts'
import { ObjectsView } from './objects-view.ts'
import type { ThingLines, ThingsSearch } from './objects/things-search.ts'

export { hasDisplay } from './display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 400 && context.iteration(false); i++);
}

/** A gallery with its page beside it, on screen. */
function shown(...halves: Gtk.Widget[]): () => void {
  const box = new Gtk.Box()
  for (const half of halves) box.append(half)
  const window = new Adw.Window({ content: box, defaultWidth: 900, defaultHeight: 600 })
  window.present()
  settle()
  return () => window.destroy()
}

const person = (id: string): EntityDefinition =>
  ({ id, name: id, components: [{ type: 'dialogue', lines: ['Hello'] }], editorData: { template: 'npc' } }) as never
const figure = (id: string) => ({ id, name: id, spriteSetId: '', animations: [] }) as unknown as CharacterDefinition

/** The Things page and the Characters page with the same two people. `library` changes it as a friend does. */
export function openLibrary() {
  Adw.init()
  const pages = {
    things() {
      const view = new ObjectsView()
      const detail = new ObjectDetailPane()
      view.attachDetail(detail)
      return { view, detail, library: (...ids: string[]) => view.setObjects(ids.map(person), true) }
    },
    characters() {
      const view = new CastView()
      const detail = new CastDetailPane()
      view.attachDetail(detail)
      return { view, detail, library: (...ids: string[]) => view.setCharacters(ids.map(figure), new Map(), true) }
    },
  }
  return Object.entries(pages).map(([name, make]) => {
    const { view, detail, library } = make()
    return {
      name,
      library,
      close: shown(view, detail),
      isEmpty: () => detail._detail_stack.get_visible_child_name() === 'empty',
      open: () => view.activeItemId,
    }
  })
}

/** The Things page with `count` things and the person Pia made last; what is listed, and which one is open. */
export function openManyThings(count: number) {
  Adw.init()
  const view = new ObjectsView()
  const detail = new ObjectDetailPane()
  view.attachDetail(detail)
  const thing = (id: string) => ({ id, name: id, components: [] })
  const pia = { ...person('Pia'), editorData: { category: 'npc' } }
  const things = [...Array.from({ length: count }, (_none, i) => thing(`Chest ${i + 1}`)), pia]
  view.setObjects(things)
  const close = shown(view, detail)
  const { _search: search } = view as unknown as { _search: ThingsSearch }
  const { entry } = search
  const listed = () => {
    const { _groups: groups } = search as unknown as { _groups: readonly ThingLines[] }
    return groups.flatMap(({ lines }) => lines.filter(({ row }) => row.get_mapped()).map(({ name }) => name))
  }
  return {
    listed,
    close,
    hasSearch: () => entry.get_mapped(),
    saysNothing: () => view._nothing_found.get_mapped(),
    look(word: string) {
      entry.set_text(word)
      entry.emit('search-changed')
      settle()
    },
    enter: () => entry.emit('activate'),
    /** A friend changes something. */
    again: () => view.setObjects([...things], true),
    show: (id: string) => view.focusObject(id),
    open: () => view.activeItemId,
  }
}

/** The page of a person called Pia, and what it stores. */
export function openPerson() {
  Adw.init()
  const view = new ObjectsView()
  const detail = new ObjectDetailPane()
  view.attachDetail(detail)
  view.setComponentRegistry(BUILT_IN_COMPONENT_SPECS)
  const pia = person('pia')
  view.setObjects([pia])
  const stored: EntityDefinition[] = []
  view.connect('object-changed', (_view: ObjectsView, json: string) => void stored.push(JSON.parse(json)))
  const close = shown(view, detail)
  return {
    stored,
    close,
    does: () => detail._behaviour_choice.getBehaviour(),
    /** As "Add an ability" does. */
    makeEnemy() {
      const components = [...pia.components, { type: 'hostile', behaviour: 'chase' }]
      detail._editor.emit('entity-changed', JSON.stringify({ ...pia, components }))
      settle()
    },
    pick: (behaviour: string) => detail._behaviour_choice.emit('behaviour-changed', behaviour),
  }
}
