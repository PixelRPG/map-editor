/** The widget half of `choose-several.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CharacterDefinition, ComponentData, EntityDefinition } from '@pixelrpg/engine'

import type { ManyActions } from '../services/many-at-once.ts'
import type { ChooseSeveral } from './choose-several.ts'
import { LibraryView } from './library-view.ts'
import { until } from '@pixelrpg/engine/until'

export { hasDisplay } from './display.probe.ts'

const { CONTROL_MASK: CTRL, SHIFT_MASK: SHIFT } = Gdk.ModifierType
export { CTRL, SHIFT }

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 400 && context.iteration(false); i++);
}

function controllers<T extends Gtk.EventController>(widget: Gtk.Widget, type: { new (): T }): T[] {
  const list = widget.observe_controllers()
  return Array.from({ length: list.get_n_items() }, (_none, i) => list.get_item(i)).filter(
    (one): one is T => one instanceof type,
  )
}

/** A key on `widget`; whether one of its own controllers took it. */
const pressKey = (widget: Gtk.Widget, keyval: number, held = 0) =>
  controllers(widget, Gtk.EventControllerKey).some(
    (keys) => (keys as unknown as { emit(...a: unknown[]): boolean }).emit('key-pressed', keyval, 0, held) === true,
  )

const PEOPLE = ['Hero', ...Array.from({ length: 12 }, (_none, i) => `Guard ${i + 1}`)]
const part = (id: string): EntityDefinition => ({
  id,
  name: id,
  components: [
    { type: 'visual', spriteSetId: 'people', spriteId: 1 },
    // The first two guards are slower, and Guard 12 stands still.
    ...(id === 'Guard 12' ? [] : [{ type: 'movement', tilesPerSec: id === 'Guard 1' || id === 'Guard 2' ? 2 : 4 }]),
  ] as ComponentData[],
})

/** The Library on the Things or the Characters page, with thirteen in the list; `actions` are told, not done. */
export function openToChoose(page: 'things' | 'characters') {
  Adw.init()
  const library = new LibraryView()
  library.chip = page
  const window = new Adw.Window({ content: library, defaultWidth: 1000, defaultHeight: 700 })
  const isThings = page === 'things'
  const view = isThings ? library.objectsView : library.castView
  const several: ChooseSeveral = view.several
  let there = PEOPLE
  const told: unknown[] = []
  const actions: ManyActions = {
    entity: (id) => (there.includes(id) ? part(id) : null),
    isHero: (id) => id === 'Hero',
    change: (ids, kind, change) => {
      const now = part(ids[0]).components.find(({ type }) => type === kind)
      told.push([kind, ids.length, now && change(now)])
    },
    delete: (ids) => void told.push(['delete', ...ids]),
  }
  several.actions = actions
  const fill = (isOther = false) => {
    if (isThings) library.objectsView.setObjects(there.map(part), true, isOther)
    else {
      const figures = there.map((id) => ({ id, name: id, spriteSetId: '', animations: [], isPlayer: id === 'Hero' }))
      library.castView.setCharacters(figures as unknown as CharacterDefinition[], new Map(), true, isOther)
    }
    settle()
  }
  window.present()
  fill()
  const parts = several as unknown as Record<'_picture' | '_speed' | '_delete', Gtk.Button> & {
    _count: Gtk.Label
    _note: Gtk.Label
    _chosen: { ids: readonly string[] }
  }
  const row = (id: string) =>
    (view as unknown as { _rows: Map<string, Gtk.ListBoxRow> })._rows.get(id) as Gtk.ListBoxRow
  const entry = (view as unknown as { _search: { entry: Gtk.SearchEntry } })._search.entry
  return {
    told,
    chosen: () => [...parts._chosen.ids],
    isOn: () => several.isOn,
    open: () => view.activeItemId,
    /** The chosen ones as they look: marked, and with a tick. */
    marked: () =>
      there.filter((id) => (row(id).get_state_flags() & Gtk.StateFlags.SELECTED) !== 0 && row(id).get_mapped()),
    says: () => [parts._count.label, ...(parts._note.visible ? [parts._note.label] : [])],
    /** The buttons to be seen; one in brackets cannot be pressed. */
    offers: () =>
      ([parts._picture, parts._speed, parts._delete] as const)
        .filter(({ visible }) => visible)
        .map((button) => {
          const words: string[] = []
          for (let c = button.get_child()?.get_first_child(); c; c = c.get_next_sibling()) {
            if (c instanceof Gtk.Label && c.visible) words.push(c.label)
          }
          return button.sensitive ? words.join(' ') : `(${words.join(' ')})`
        }),
    newIsSeen: () => library._new_stack.visible,
    /** The key goes to the row first, then to the page. The list between them takes Ctrl+A and does nothing with it. */
    key(id: string, keyval: number, held = 0) {
      const isForList = keyval === Gdk.KEY_a && held === CTRL
      const isTaken = pressKey(row(id), keyval, held) || (!isForList && pressKey(view, keyval, held))
      settle()
      return isTaken
    },
    /** "Choose several" in the menu of a row. */
    menu(id: string) {
      view.activate_action('several.begin', GLib.Variant.new_string(id))
      settle()
    },
    hasMenu(id: string) {
      pressKey(row(id), Gdk.KEY_Menu)
      settle()
      const { _rowContextMenu: menu } = view as unknown as { _rowContextMenu: { _popover: Gtk.Popover | null } | null }
      return menu?._popover?.visible === true
    },
    closeMenu() {
      const { _rowContextMenu: menu } = view as unknown as { _rowContextMenu: { _popover: Gtk.Popover | null } | null }
      menu?._popover?.popdown()
      settle()
    },
    look(word: string) {
      entry.set_text(word)
      entry.emit('search-changed')
      settle()
    },
    press(name: 'picture' | 'speed' | 'delete') {
      parts[`_${name}`].emit('clicked')
      settle()
    },
    /** What the dialog about the speed says; then it is answered with `speed`. */
    async answerSpeed(speed: number) {
      const dialog = () => window.get_visible_dialog()
      await until(() => dialog() !== null)
      const group = find(dialog(), Adw.PreferencesGroup)
      const said = group?.get_description() ?? ''
      find(dialog(), Adw.SpinRow)?.set_value(speed)
      blueIn(dialog())?.emit('clicked')
      settle()
      return said
    },
    keep(...ids: string[]) {
      there = ids
      fill()
    },
    openAnother: () => fill(true),
    async leave() {
      library.chip = page === 'things' ? 'characters' : 'things'
      // It slides away.
      await until(() => !view.get_mapped())
    },
    close: () => window.destroy(),
  }
}

function blueIn(root: Gtk.Widget | null): Gtk.Button | null {
  if (root instanceof Gtk.Button && root.has_css_class('suggested-action')) return root
  for (let child = root?.get_first_child() ?? null; child; child = child.get_next_sibling()) {
    const found = blueIn(child)
    if (found) return found
  }
  return null
}

function find<T extends Gtk.Widget>(root: Gtk.Widget | null, type: { new (): T }): T | null {
  if (root instanceof type) return root
  for (let child = root?.get_first_child() ?? null; child; child = child.get_next_sibling()) {
    const found = find(child, type)
    if (found) return found
  }
  return null
}

export const { KEY_space: SPACE, KEY_Escape: ESCAPE, KEY_a: A } = Gdk
