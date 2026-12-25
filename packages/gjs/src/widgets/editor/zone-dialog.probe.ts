/**
 * The widget half of `zone-dialog.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { presentZoneDialog, type ZoneSettings } from './zone-dialog.ts'
import { ZoneList } from './zone-list.ts'

export { hasDisplay } from './pixel-probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function find<T extends Gtk.Widget>(root: Gtk.Widget, type: new (...args: never[]) => T): T | null {
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    if (child instanceof type) return child
    const found = find(child, type)
    if (found) return found
  }
  return null
}

/**
 * Open the dialog on "Pond", let `typed` be written into the name and `later`
 * arrive from outside, then close it. Reports the names it asked to set.
 */
export function renamed(options: { typed?: string; later?: ZoneSettings; soundOn?: boolean }): {
  names: string[]
  shown: string
  musicSensitive: boolean
} {
  const window = new Adw.ApplicationWindow()
  window.set_content(new Gtk.Box())
  window.present()
  const names: string[] = []
  const handle = presentZoneDialog(window, {
    name: 'Pond',
    soundId: '',
    mood: '',
    moodMap: () => null,
    refOptions: {},
    soundOn: options.soundOn ?? true,
    onRename: (name) => names.push(name),
    onMusic: () => {},
    onMood: () => {},
    onDelete: () => {},
  })
  settle()
  const entry = find(handle.dialog, Adw.EntryRow)
  const music = find(handle.dialog, Adw.ActionRow)
  if (options.typed !== undefined) entry?.set_text(options.typed)
  // The open dialog puts the cursor into the name, sooner or later; words under a cursor stay.
  else window.set_focus(null)
  if (options.later) handle.update(options.later)
  const shown = entry?.get_text() ?? ''
  const musicSensitive = music?.get_sensitive() ?? false
  handle.dialog.force_close()
  settle()
  window.destroy()
  return { names, shown, musicSensitive }
}

/** Rename and arm a zone while its row's "⋯" has the focus, and report whether it still has it. */
export function focusKeptThroughRename(): boolean {
  const window = new Adw.ApplicationWindow()
  const list = new ZoneList()
  window.set_content(list)
  const zone = { id: 'pond', name: 'Pond', colour: '#ff7800', tiles: 0, armed: false }
  list.setZones([zone])
  window.present()
  settle()
  const settings = find(list, Gtk.Button)
  settings?.grab_focus()
  list.setZones([{ ...zone, name: 'Lake', armed: true }])
  settle()
  const kept = !!settings && window.get_focus() === settings
  window.destroy()
  return kept
}
