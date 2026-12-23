/**
 * The widget half of `event-action-focus.probe.spec.ts`, loaded lazily so
 * the node test bundle never sees `gi://`.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { EventActionListEditor } from './event-action-list-editor.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function find(widget: Gtk.Widget, match: (w: Gtk.Widget) => boolean): Gtk.Widget | null {
  if (match(widget)) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find(child, match)
    if (hit) return hit
  }
  return null
}

export function focusAcrossRename(): { redrawn: boolean; focusedText: string | null; cursor: number | null } {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setData({
    type: 'actions',
    actions: [
      { id: 'text', type: 'show-text', text: 'Hello there' },
      { id: 'call', type: 'call-routine', routineId: 'r' },
    ],
  } as never)
  editor.setRefOptions({ routines: [{ value: 'r', label: 'Before' }] })
  const page = new Adw.PreferencesPage()
  page.add(editor)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()

  const rows = () => find(editor, (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow | null
  const first = rows()
  first?.set_expanded(true)
  settle()
  const typedIn = () => find(editor, (w) => w instanceof Gtk.Text && w.get_text() === 'Hello there') as Gtk.Text | null
  const text = typedIn()
  text?.grab_focus()
  text?.set_position(3)
  settle()

  editor.setRefOptions({ routines: [{ value: 'r', label: 'After' }] })
  settle()

  const focus = window.get_focus()
  const result = {
    redrawn: rows() !== first,
    focusedText: focus instanceof Gtk.Text ? focus.get_text() : null,
    cursor: focus instanceof Gtk.Text ? focus.get_position() : null,
  }
  window.destroy()
  return result
}

/** A thing is renamed (by a peer, say) while the person types: the look's row follows, the cursor stays. */
export function focusAcrossThingRename(): { title: string | null; focusedText: string | null; cursor: number | null } {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setData({
    type: 'actions',
    actions: [
      { id: 'text', type: 'show-text', text: 'Hello there' },
      { id: 'look', type: 'camera-look-at', target: 'placement', targetPlacementId: 'p' },
    ],
  } as never)
  const placements = (label: string) => [{ value: 'p', label, mapId: 'm', mapName: 'Map', tileX: 0, tileY: 0 }]
  editor.setRefOptions({ placements: placements('Box') })
  const page = new Adw.PreferencesPage()
  page.add(editor)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()

  const first = find(editor, (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow | null
  first?.set_expanded(true)
  settle()
  const text = find(editor, (w) => w instanceof Gtk.Text && w.get_text() === 'Hello there') as Gtk.Text | null
  text?.grab_focus()
  text?.set_position(3)
  settle()

  editor.setRefOptions({ placements: placements('Chest') })
  settle()

  const look = find(editor, (w) => w instanceof Adw.ExpanderRow && w.title.includes('Chest')) as Adw.ExpanderRow | null
  const focus = window.get_focus()
  const result = {
    title: look?.title ?? null,
    focusedText: focus instanceof Gtk.Text ? focus.get_text() : null,
    cursor: focus instanceof Gtk.Text ? focus.get_position() : null,
  }
  window.destroy()
  return result
}
