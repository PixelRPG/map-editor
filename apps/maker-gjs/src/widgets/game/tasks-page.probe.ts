/**
 * The widget half of `tasks-page.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { TaskData } from '@pixelrpg/engine'

import { TasksPage, type TasksPageModel } from './tasks-page.ts'

export { hasDisplay } from '../display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function* within(widget: Gtk.Widget): Iterable<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

/** msgid → German, straight from the catalogue. */
function german(): [string, string][] {
  const [, bytes] = GLib.file_get_contents('../../packages/translations/de.po')
  const string = (lines: string) =>
    [...lines.matchAll(/"(.*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string).join('')
  const entries = new TextDecoder().decode(bytes).matchAll(/^msgid ((?:".*"\n)+)msgstr ((?:".*"\n?)+)/gm)
  return [...entries].map((m) => [string(m[1]), string(m[2])])
}

/** Put the German words on every label `root` holds, filled-in ones included. */
function translate(root: Gtk.Widget): string[] {
  const words = german()
  const patterns = words
    .filter(([id]) => /%[sd]/.test(id))
    .map(([id, str]) => {
      const source = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%[sd]/g, '(.+)')
      return [new RegExp(`^${source}$`), str] as const
    })
  const plain = new Map(words)
  const shown: string[] = []
  for (const widget of within(root)) {
    if (!(widget instanceof Gtk.Label)) continue
    const label = widget.get_label()
    let next = plain.get(label)
    for (const [pattern, str] of next ? [] : patterns) {
      const found = label.match(pattern)
      if (!found) continue
      let at = 1
      next = str.replace(/%[sd]/g, () => plain.get(found[at]) ?? found[at++])
      break
    }
    if (next) widget.set_label(next)
    shown.push(next ?? label)
  }
  return shown
}

const LANTERN: TaskData = {
  id: 'lantern',
  title: 'Finde die Laterne am Teich hinter dem alten Haus',
  doneWhen: { type: 'flag-is', flag: 'lantern-done', equals: true },
}

const MODEL: TasksPageModel = {
  project: '/p',
  tasks: [LANTERN, { ...LANTERN, id: 'boat', title: 'Donaudampfschifffahrtsgesellschaft besuchen' }],
  languages: { default: 'de', others: ['en'], plain: 'de' },
  isOn: false,
  neverDone: () => ['lantern', 'boat'],
}

export function openTasks() {
  const page = new TasksPage()
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640, content: page })
  window.present()
  const saved: TaskData[] = []
  const left: string[] = []
  let model: TasksPageModel = MODEL
  const callbacks: Parameters<TasksPage['bindCallbacks']>[0] = {
    create: () => null,
    save: (task) => {
      saved.push(task)
      model = { ...model, tasks: model.tasks.map((t) => (t.id === task.id ? task : t)) }
      page.setData(model)
    },
    left: (id) => void left.push(id),
    move: () => {},
    remove: (id) => {
      model = { ...model, tasks: model.tasks.filter((t) => t.id !== id) }
      page.setData(model)
    },
    turnOn: () => {
      model = { ...model, isOn: true }
      page.setData(model)
    },
    refOptions: () => ({
      flags: [{ value: 'lantern-done', label: 'Finde die Laterne am Teich: erledigt', kind: 'yes-no' }],
    }),
  }
  page.bindCallbacks(callbacks)
  page.setData(model)
  settle()
  const dialog = () => window.get_visible_dialog()
  const all = <T extends Gtk.Widget>(type: new (...args: never[]) => T) => {
    const root = dialog()?.get_child()
    return root ? [...within(root)].filter((widget): widget is T => widget instanceof type) : []
  }
  const least = (widget: Gtk.Widget) => widget.measure(Gtk.Orientation.HORIZONTAL, -1)[0]
  return {
    saved,
    left,
    listWidth() {
      const words = translate(page)
      return { width: least(page), words }
    },
    pageWidth() {
      page.editTask('lantern', true)
      settle()
      const root = dialog()?.get_child()
      if (!root) throw new Error('the task has no page')
      const words = translate(root)
      return { width: least(root), words }
    },
    /** Whether an opened page leaves the keyboard of a phone down: the focus is in no entry. */
    focusInEntry() {
      page.editTask('lantern')
      settle()
      const focus = window.get_focus()
      const found = focus instanceof Gtk.Text || focus?.get_ancestor(Adw.EntryRow.$gtype) != null
      dialog()?.force_close()
      settle()
      return found
    },
    /** The labels of a page that show `name`: a title may hold what markup reads as its own. */
    showsName(name: string): number {
      dialog()?.force_close()
      settle()
      page.bindCallbacks({
        ...callbacks,
        refOptions: () => ({ flags: [{ value: 'lantern-done', label: name, kind: 'yes-no' }] }),
      })
      page.editTask('lantern')
      settle()
      const texts = all(Gtk.Label).map((label) => label.get_text())
      // Sentences only: the flag’s own chooser shows the bare name.
      const found = texts.filter((text) => text !== name && text.includes(name)).length
      dialog()?.force_close()
      settle()
      page.bindCallbacks(callbacks)
      return found
    },
    /** What a new task's page offers: the kinds in their order, and the flag that comes with "The game remembers". */
    newTask() {
      const task: TaskData = { ...LANTERN, id: 'crown', doneWhen: { type: 'has-item', itemId: '' } }
      model = { ...model, tasks: [...model.tasks, task] }
      const flag = (value: string) => ({ value, label: value, kind: 'yes-no' as const })
      page.bindCallbacks({
        ...callbacks,
        refOptions: () => ({ flags: [flag('other'), flag('crown-done')], items: [] }),
      })
      page.setData(model)
      page.editTask('crown')
      settle()
      // The first is that of "Shows when", which is hidden.
      const kind = all(Adw.ComboRow).findLast((row) => row.title === 'What it is about')
      const names = kind?.get_model() as Gtk.StringList
      const kinds = Array.from({ length: names.get_n_items() }, (_v, i) => names.get_string(i))
      const [selected] = [kind?.get_selected()]
      kind?.set_selected(kinds.indexOf('The game remembers'))
      settle()
      dialog()?.force_close()
      settle()
      page.bindCallbacks(callbacks)
      return { kinds: kinds.slice(0, 3), selected, flag: saved.at(-1)?.doneWhen }
    },
    /** Whether the page of "lantern" says what to do next, when nothing in the game ticks off the tasks `neverDone`. */
    saysWhatToDoNext(neverDone: readonly string[]): boolean {
      const before = model
      model = { ...model, neverDone: () => neverDone }
      page.setData(model)
      page.editTask('lantern')
      settle()
      const group = all(Adw.PreferencesGroup).find(({ title }) => title === 'What to do next')
      const says = group?.get_visible() === true
      dialog()?.force_close()
      settle()
      model = before
      page.setData(model)
      return says
    },
    /** Whether the note "Tasks are switched off" stands above the list: before, after a press on "Turn on", and on the next visit. */
    noteAcrossTurningOn(): boolean[] {
      // By its place: an earlier look may have put German words on it.
      const button = [...within(page)].find((widget) => widget instanceof Gtk.Button)
      const note = button?.get_ancestor(Gtk.ListBox.$gtype)
      if (!(button instanceof Gtk.Button) || !note) throw new Error('nothing to press')
      const seen = [note.get_visible()]
      button.emit('clicked')
      seen.push(note.get_visible())
      window.set_content(null)
      window.set_content(page)
      settle()
      seen.push(note.get_visible())
      return seen
    },
    /** Clear the title as a person would, then close the page. */
    emptyTitleAndClose() {
      const before = saved.length
      page.editTask('lantern')
      settle()
      const title = all(Adw.EntryRow)[0]
      title.set_text('F')
      title.set_text('')
      settle()
      dialog()?.force_close()
      settle()
      return saved.slice(before).map((task) => task.title)
    },
    /** Delete it from under an open page: the page goes. */
    deleteWhileOpen() {
      page.editTask('boat')
      settle()
      const remove = all(Adw.ButtonRow).find((row) => row.has_css_class('destructive-action'))
      remove?.activate()
      settle()
      return { isOpen: dialog() !== null }
    },
    close: () => window.destroy(),
  }
}
