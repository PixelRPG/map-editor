/**
 * The widget half of `texts-page.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectData } from '@pixelrpg/engine'

import type { TextsStore } from '../../services/text-places.ts'
import { TextsPageModel } from '../../services/texts-page.model.ts'
import { TextsPage } from './texts-page.ts'

export { hasDisplay } from '../display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 400 && context.iteration(false); i++);
}

function* within(widget: Gtk.Widget): Iterable<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

function controllers(widget: Gtk.Widget): unknown[] {
  const list = widget.observe_controllers()
  return Array.from({ length: list.get_n_items() }, (_, i) => list.get_item(i))
}

const LONG = 'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichen'

const say = (id: string, name: string, ...lines: unknown[]) => ({
  id,
  name,
  components: [{ type: 'dialogue', lines }],
})

/** A store that holds the library only, and counts what is written into it. */
function library(count: number) {
  const data = {
    languages: { default: 'en', others: ['de'] },
    entityLibrary: [
      say('keeper', LONG, 'Hello', { en: 'Bye', de: 'Tschüss' }, LONG),
      say('gate', 'Gate', 'Locked'),
      ...Array.from({ length: count }, (_, i) => say(`p${i}`, `Person ${i}`, `Line ${i}`)),
    ],
    items: [{ id: 'key', name: 'Key', kind: 'key' }],
  } as unknown as GameProjectData
  const written: string[] = []
  const library = () => data.entityLibrary ?? []
  const store: TextsStore = {
    data,
    mapDatas: () => [],
    findEntity: (id) => library().find((entity) => entity.id === id) ?? null,
    upsertEntity(entity) {
      written.push(entity.id)
      library()[library().findIndex(({ id }) => id === entity.id)] = entity
    },
    items: () => data.items ?? [],
    upsertItem: (item) => (data.items = [item]),
    routines: () => [],
    upsertRoutine: () => null,
    tasks: () => [],
    upsertTask: () => null,
    setGameName: () => false,
    maps: { setMapName: () => false },
    changePlacement: () => false,
    asOneStep: (run) => run(),
  }
  const lineOf = (id: string, at: number) =>
    (store.findEntity(id)?.components[0] as unknown as { lines: unknown[] }).lines[at]
  return { data, store, written, lineOf }
}

export function openTexts(count = 0) {
  const game = library(count)
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  const under = new Gtk.Button()
  window.set_content(under)
  window.present()
  const model = new TextsPageModel(game.store, 'de')
  const done: string[] = []
  const page = new TextsPage(
    model,
    { label: 'Deutsch', isDefault: false },
    {
      play: () => done.push('play'),
      makeDefault: () => done.push('make-default'),
      remove: () => done.push('remove'),
      open: (link) => done.push(`${link.action} ${String(link.target)}`),
    },
  )
  page.onClosed(() => done.push('closed'))
  page.present(under)
  settle()
  const root = () => window.get_visible_dialog()?.get_child()
  const all = <T extends Gtk.Widget>(type: new (...args: never[]) => T) =>
    [...(root() ? within(root() as Gtk.Widget) : [])].filter((widget): widget is T => widget instanceof type)
  const wordsIn = ({ buffer }: Gtk.TextView) => buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), false)
  const fields = () => all(Gtk.TextView)
  const type = (at: number, words: string) => fields()[at].buffer.set_text(words, -1)
  const first = fields()[0]
  const focused = () => fields().findIndex((field) => window.get_focus() === field)
  const press = (at: number, key: number, modifiers: number) => {
    const [keys] = controllers(fields()[at]).filter(
      (one): one is Gtk.EventControllerKey =>
        one instanceof Gtk.EventControllerKey && one.get_propagation_phase() === Gtk.PropagationPhase.CAPTURE,
    )
    return keys.emit('key-pressed', key, 0, modifiers) as unknown as boolean
  }
  return {
    ...game,
    page,
    done,
    type,
    words: () => fields().map(wordsIn),
    /** How high a field wants to be on a phone. */
    height: (at: number) => fields()[at].measure(Gtk.Orientation.VERTICAL, 336)[1],
    /** Every word the page shows outside the fields. */
    labels: () => all(Gtk.Label).map((label) => label.get_label()),
    leastWidth: () => root()?.measure(Gtk.Orientation.HORIZONTAL, -1)[0] ?? Number.NaN,
    /** Press Enter in a field, as the key controller hears it. */
    enter: (at: number, shift = false) => press(at, 0xff0d, shift ? 1 : 0),
    /** Press Ctrl+Enter in a field: its words stay as they are. */
    keep: (at: number) => press(at, 0xff0d, Gdk.ModifierType.CONTROL_MASK),
    /** Whether it is the one in view is asked of its stack: before the page is drawn nothing is mapped. */
    keepButtons: () =>
      all(Gtk.Button).filter(
        (b) => b.label === 'Stays as it is' && (b.get_parent() as Gtk.Stack).get_visible_child() === b,
      ),
    /** Press Tab where the keyboard is: the field hears it first, else GTK moves on. */
    tab(modifiers = 0) {
      const at = focused()
      if (at < 0 || !press(at, modifiers & 1 ? 0xfe20 : 0xff09, modifiers)) {
        const { TAB_BACKWARD, TAB_FORWARD } = Gtk.DirectionType
        window.get_focus()?.emit('move-focus', modifiers & 1 ? TAB_BACKWARD : TAB_FORWARD)
      }
      settle()
      return focused()
    },
    leave(at: number) {
      const [focus] = controllers(fields()[at]).filter((one) => one instanceof Gtk.EventControllerFocus)
      focus.emit('leave')
      // It stores once the focus is done moving.
      settle()
    },
    focused,
    focus: (at: number) => fields()[at].grab_focus(),
    /** Whether a field moves the keyboard itself on Tab. */
    takesTab: (at: number, modifiers = 0) => press(at, modifiers & 1 ? 0xfe20 : 0xff09, modifiers),
    /** Whether the keyboard can stop at each heading that leads somewhere. */
    headings: () =>
      all(Gtk.Button)
        .filter((button) => button.has_css_class('text-owner'))
        .map((button) => button.get_focusable()),
    canUndo: () => all(Gtk.Button).filter((b) => b.iconName === 'edit-undo-symbolic' && b.get_mapped()).length,
    undo(at: number) {
      all(Gtk.Button)
        .filter((button) => button.iconName === 'edit-undo-symbolic')
        [at].emit('clicked')
    },
    showAll() {
      all(Adw.ToggleGroup)[0].set_active_name('all')
      settle()
    },
    follow(title: string) {
      all(Gtk.Button)
        .find((button) => [...within(button)].some((one) => one instanceof Gtk.Label && one.get_label() === title))
        ?.emit('clicked')
      settle()
    },
    /** What the end of the closing animation does to the first field. */
    goOffScreen: () => first?.emit('unmap'),
    isOpen: () => window.get_visible_dialog() !== null,
    settle,
    close() {
      page.discard()
      settle()
      window.destroy()
    },
  }
}
