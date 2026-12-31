/**
 * The widget half of `add-graphics-dialog.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'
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

/** Ask to take `id` off the map, which is `now` like that; what the dialog shows then. */
export function removeInUse(id: string, before: MapSheet[], now: MapSheet[]) {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const dialog = new AddGraphicsDialog()
  dialog.offerForMap([], [], before)
  dialog.connect('sheet-taken-off', () => dialog.keepOnMap(id, now))
  dialog.present(window)
  const rows = () => sheetRows(dialog._on_map_group)
  rows()
    .find(({ text }) => text.startsWith(`${id}:`))
    ?.button?.emit('clicked')
  const isOpen = dialog.get_root() !== null
  const focus = window.get_focus()
  const focused = focus instanceof Gtk.Button ? focus.label : null
  const answer = { isOpen, focused, rows: rows().map(({ text, button }) => `${text} [${button?.label ?? ''}]`) }
  dialog.force_close()
  window.destroy()
  return answer
}

/** As {@link removeInUse}, in a window of `height`, too low for all of it: which part of the row is in sight a moment later, from 0 to 1. */
export async function reasonInSight(id: string, before: MapSheet[], now: MapSheet[], height: number): Promise<number> {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: height })
  window.present()
  const dialog = new AddGraphicsDialog()
  dialog.offerForMap([], [card('pack', 'added')], before)
  dialog.present(window)
  const rowOf = () => (dialog as unknown as { _rows: Map<string, Gtk.Widget> })._rows.get(id)
  const viewport = dialog._scroller.child as Gtk.Viewport
  const partOf = (widget: Gtk.Widget | null | undefined) => {
    const [, at] = widget?.compute_bounds(viewport) ?? [false, null]
    if (!at || at.get_height() === 0) return 0
    const bottom = Math.min(at.get_y() + at.get_height(), viewport.get_height())
    return Math.max(0, bottom - Math.max(at.get_y(), 0)) / at.get_height()
  }
  await until(() => (rowOf()?.get_height() ?? 0) > 0)
  // The button that was pressed is as far up as it takes to see it.
  const button = suffixOf(rowOf() as Gtk.Widget)
  button?.grab_focus()
  await until(() => partOf(button) === 1)
  dialog.keepOnMap(id, now)
  await until(() => (rowOf()?.get_height() ?? 0) > 0 && partOf(rowOf()) === 1)
  const seen = partOf(rowOf())
  dialog.force_close()
  window.destroy()
  return seen
}

/** Tap the two ways to a picture of one's own; what is asked for. */
export function tapsForOwn(): string[] {
  const asked: string[] = []
  for (const row of ['_draw_row', '_import_row'] as const) {
    const dialog = new AddGraphicsDialog()
    dialog.connect('draw-requested', () => asked.push('draw'))
    dialog.connect('import-requested', () => asked.push('import'))
    dialog[row].emit('activated')
  }
  return asked
}

/** The cards of a shelf with one sheet and two figures one sees at first, after asking for the figures, and with new cards then. */
export async function figuresOnShelf(): Promise<string[][]> {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const dialog = new AddGraphicsDialog()
  const cards = [card('land', 'new'), ...['owl', 'plum'].map((id) => ({ ...card(id, 'new'), figure: true }))]
  dialog.setPacks(cards)
  dialog.present(window)
  const seen = () =>
    buttons(dialog._shelf)
      .filter((button) => button.get_mapped())
      .map((button) => button.get_tooltip_text() ?? '')
  await until(() => seen().length > 0)
  const steps = [seen()]
  const more = moreButton(dialog._shelf)
  more?.emit('clicked')
  steps.push(seen())
  dialog.setPacks(cards.map((each) => ({ ...each, state: 'attach' })))
  steps.push(seen())
  dialog.force_close()
  window.destroy()
  return steps
}

function moreButton(widget: Gtk.Widget): Gtk.Button | null {
  if (widget instanceof Gtk.Button) return widget.get_label() === 'Show the figures' ? widget : null
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const button = moreButton(child)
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
  dialog.connect('sheet-taken-off', (_d: AddGraphicsDialog, id: string) => {
    asked.push(`off ${id}`)
  })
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
