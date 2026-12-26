/** The widget half of `routine-visit.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import type { ComponentRefOptions } from './component-inspector.ts'
import { EventActionListEditor } from './event-action-list-editor.ts'
import { lookIntoCards, openCardOf } from './open-cards.probe.ts'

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

const titled = (title: string) => (widget: Gtk.Widget) => widget instanceof Adw.PreferencesRow && widget.title === title

/** One "Run a routine" in a window that writes down which routines are visited. */
export function openCall(routineId: string, hostRoutine: string | null = null) {
  Adw.init()
  const routines = [
    { value: 'greet', label: 'Greet' },
    { value: 'race', label: 'Race', empty: true },
  ]
  const editor = new EventActionListEditor()
  const options = (): ComponentRefOptions => ({
    routines: [...routines],
    createRoutine: (name) => {
      routines.push({ value: name.toLowerCase(), label: name, empty: true })
      editor.setRefOptions(options())
      return name.toLowerCase()
    },
  })
  const steps: string[] = []
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  const visit = new Gio.SimpleAction({ name: 'visit-routine', parameterType: new GLib.VariantType('s') })
  visit.connect('activate', (_a, id) => steps.push(`visit ${id?.unpack()}`))
  const actions = new Gio.SimpleActionGroup()
  actions.add_action(visit)
  window.insert_action_group('win', actions)
  if (hostRoutine) editor.setRoutineId(hostRoutine)
  editor.setRefOptions(options())
  editor.setData({ type: 'actions', actions: [{ id: 'a', type: 'call-routine', routineId }] })
  editor.connect('data-changed', (_e, json) => {
    const data = JSON.parse(json)
    steps.push(`store ${data.actions[0].routineId}`)
    editor.setData(data)
  })
  window.set_content(editor)
  window.present()
  const row = () => find<Adw.ActionRow>(lookIntoCards(editor), titled('Change what it does'))
  return {
    steps,
    subtitle: () => row()?.subtitle ?? null,
    focused: () => (window.get_focus() as Adw.PreferencesRow | null)?.title ?? null,
    async press() {
      row()?.emit('activated')
      await settle()
    },
    async makeNew(name: string) {
      openCardOf(find<Adw.ActionRow>(lookIntoCards(editor), titled('Routine')))?.emit('activated')
      await settle()
      const chooser = window.get_visible_dialog()
      if (chooser) find<Adw.ActionRow>(chooser, titled('New routine…'))?.emit('activated')
      await settle()
      const dialog = window.get_visible_dialog() as Adw.AlertDialog
      find<Gtk.Entry>(dialog.extraChild as Gtk.Widget, (w) => w instanceof Gtk.Entry)?.set_text(name)
      dialog.emit('response', 'create')
      dialog.force_close()
      // The page opens once the chooser has slid away.
      await until(() => steps.some((step) => step.startsWith('visit')))
    },
    close: () => window.destroy(),
  }
}
