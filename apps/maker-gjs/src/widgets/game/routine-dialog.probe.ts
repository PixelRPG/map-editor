/**
 * The widget half of `routine-dialog.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'
import { EventActionListEditor } from '@pixelrpg/gjs'
import { atRest } from '@pixelrpg/gjs/at-rest'

import { presentRoutineDialog } from './routine-dialog.ts'

export { hasDisplay } from '../display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function find<T extends Gtk.Widget>(widget: Gtk.Widget, match: (w: Gtk.Widget) => w is T): T | null {
  if (match(widget)) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find(child, match)
    if (hit) return hit
  }
  return null
}

function open() {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  settle()
  const saved: string[] = []
  const page = presentRoutineDialog(
    host,
    { id: 'r', name: 'Before', note: '', actions: [], usages: [] },
    { refOptions: { routines: [] }, fullView: false, mayLeave: true },
    { save: (routine) => saved.push(routine.name), remove: () => {}, open: () => {} },
  )
  return { window, page, saved }
}

function openAndSettle() {
  const opened = open()
  settle()
  return opened
}

/** Somebody is in the name as soon as it is on screen: whether they still are once the page has come to rest. */
export async function staysInTheName(): Promise<boolean> {
  const { window, page } = open()
  const name = find(window, (w): w is Adw.EntryRow => w instanceof Adw.EntryRow)
  if (!name) throw new Error('routine page without its name row')
  await until(() => name.get_mapped())
  name.grab_focus()
  await atRest(window)
  const stays = window.get_focus()?.is_ancestor(name) === true
  page.discard()
  window.destroy()
  return stays
}

/** Type a name without applying it, then end the page the given way. */
export function pendingName(end: 'close' | 'discard'): { saved: string[] } {
  const { window, page, saved } = openAndSettle()
  const name = find(window, (w): w is Adw.EntryRow => w instanceof Adw.EntryRow)
  const editor = find(window, (w): w is EventActionListEditor => w instanceof EventActionListEditor)
  if (!name || !editor) throw new Error('routine page without its name row or editor')
  name.set_text('Typed')
  settle()
  page[end]()
  settle()
  // What an idle commit or an open action page would still send after the page is gone.
  if (end === 'discard') editor.emit('data-changed', JSON.stringify({ type: 'actions', actions: [] }))
  window.destroy()
  return { saved }
}

/** Whether a tap on the thing that runs the routine leads there. */
export function usageLeads(mayLeave: boolean): boolean {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const link = { action: 'win.open-object', target: 'sign' }
  const usage = { key: 'u', ownerKind: 'thing', ownerName: 'Old sign', mapName: null, link } as const
  const page = presentRoutineDialog(
    window,
    { id: 'r', name: 'Greeting', note: '', actions: [], usages: [usage] },
    { refOptions: { routines: [] }, fullView: false, mayLeave },
    { save: () => {}, remove: () => {}, open: () => {} },
  )
  settle()
  const dialog = window.get_visible_dialog()?.get_child()
  const row = dialog && find(dialog, (w): w is Adw.ActionRow => w instanceof Adw.ActionRow && w.title === 'Old sign')
  const leads = row?.activatable
  page.discard()
  window.destroy()
  if (leads === undefined) throw new Error('no row for the thing that runs the routine')
  return leads
}

export async function initialFocus(): Promise<{ focusInside: boolean; focusInEntry: boolean }> {
  const { window, page } = openAndSettle()
  const isInside = () => {
    const [focus, dialog] = [window.get_focus(), window.get_visible_dialog()]
    return focus !== null && dialog !== null && (focus === dialog || focus.is_ancestor(dialog))
  }
  await until(isInside)
  // The dialog chooses once more when it is on screen, and may not choose the name then: a while in which it would.
  await new Promise<void>((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 300, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })
  const focus = window.get_focus()
  const name = find(window, (w): w is Adw.EntryRow => w instanceof Adw.EntryRow)
  const result = {
    focusInside: isInside(),
    focusInEntry: focus instanceof Gtk.Text || (!!focus && !!name && focus.is_ancestor(name)),
  }
  page.discard()
  window.destroy()
  return result
}
