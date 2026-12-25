/**
 * The widget half of `add-graphics-dialog.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { StarterPackCard } from '@pixelrpg/gjs'

import type { MapSheet } from '../../services/map-sheets.ts'
import { AddGraphicsDialog } from './add-graphics-dialog.ts'

export { hasDisplay } from '../display.probe.ts'

const card = (id: string, state: StarterPackCard['state']): StarterPackCard => ({
  id,
  name: id,
  license: '',
  state,
  preview: null,
})

function buttons(widget: Gtk.Widget): Gtk.Button[] {
  const found = widget instanceof Gtk.Button && widget.has_css_class('card') ? [widget] : []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...buttons(child))
  return found
}

function sheetRows(widget: Gtk.Widget): { text: string; button: Gtk.Button | null }[] {
  if (widget instanceof Adw.ActionRow)
    return [{ text: `${widget.title}: ${widget.subtitle}`, button: suffixOf(widget) }]
  const found = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...sheetRows(child))
  return found
}

function suffixOf(widget: Gtk.Widget): Gtk.Button | null {
  if (widget instanceof Gtk.Button) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const button = suffixOf(child)
    if (button) return button
  }
  return null
}

/** Offer own `sheets` beside one pack that is on the map already, tap every card; what is asked for. */
export function tapsForMap(sheets: string[], onMap: MapSheet[] = []) {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  const dialog = new AddGraphicsDialog()
  dialog.offerForMap(
    sheets.map((id) => card(id, 'attach')),
    [card('pack', 'added')],
    onMap,
  )
  const asked: string[] = []
  dialog.connect('sheet-selected', (_d: AddGraphicsDialog, id: string) => asked.push(`sheet ${id}`))
  dialog.connect('pack-selected', (_d: AddGraphicsDialog, id: string) => asked.push(`pack ${id}`))
  dialog.connect('sheet-taken-off', (_d: AddGraphicsDialog, id: string) => asked.push(`off ${id}`))
  dialog.connect('tiles-shown', (_d: AddGraphicsDialog, id: string) => asked.push(`show ${id}`))
  const content = dialog.get_child()
  const cards = content ? buttons(content) : []
  const isShelfShown = dialog._own_shelf.get_visible()
  for (const button of cards) if (button.get_sensitive()) button.emit('clicked')
  const rows = content ? sheetRows(content) : []
  for (const row of rows) row.button?.emit('clicked')
  window.destroy()
  if (onMap.length > 0) return { rows: rows.map(({ text }) => text), asked }
  return { isShelfShown, asked }
}
