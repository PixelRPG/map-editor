/** The widget half of `library-pages.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS, type CharacterDefinition, type EntityDefinition } from '@pixelrpg/engine'

import { CastDetailPane } from './cast/cast-detail-pane.ts'
import { CastView } from './cast-view.ts'
import { ObjectDetailPane } from './objects/object-detail-pane.ts'
import { ObjectsView } from './objects-view.ts'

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
      const show = (id: string) => view.focusObject(id)
      return { view, detail, show, library: (...ids: string[]) => view.setObjects(ids.map(person), true) }
    },
    characters() {
      const view = new CastView()
      const detail = new CastDetailPane()
      view.attachDetail(detail)
      const show = (id: string) => view.focusCharacter(id)
      const library = (...ids: string[]) => view.setCharacters(ids.map(figure), new Map(), true)
      return { view, detail, show, library }
    },
  }
  return Object.entries(pages).map(([name, make]) => {
    const { view, detail, show, library } = make()
    return {
      name,
      library,
      close: shown(view, detail),
      isEmpty: () => detail._detail_stack.get_visible_child_name() === 'empty',
      open: () => view.activeItemId,
      /** Open `id` as the app does after it was made; whether its row is chosen, and how far down it is in the list one sees, 0 to 1. */
      show(id: string) {
        show(id)
        const row = (view as unknown as { _rows: Map<string, Gtk.Widget> })._rows.get(id)
        const viewport = row?.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport
        for (let i = 0; i < 200 && !viewport.vadjustment?.value; i++) {
          settle()
          GLib.usleep(5000)
        }
        // From the content and how far it is scrolled: where the row is drawn only follows with the next layout.
        const [, at] = row?.compute_bounds(viewport.get_child() as Gtk.Widget) ?? [false, null]
        const down = (at?.get_y() ?? -1) - (viewport.vadjustment?.value ?? 0)
        const isChosen = ((row?.get_state_flags() ?? 0) & Gtk.StateFlags.SELECTED) !== 0
        return { isChosen, place: down / viewport.get_height() }
      },
    }
  })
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
