/** The widget half of `kept-rows.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CreditEntry } from '@pixelrpg/engine'

import type { FlagRow, FlagUsageRow } from '../../services/game-flags.model.ts'
import { GameView } from '../game-view.ts'
import { FlagListRow } from './flags-list.ts'
import { KeptRows } from './kept-rows.ts'

export { hasDisplay } from '../display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function rowsOf(list: Gtk.Widget): Gtk.ListBoxRow[] {
  const rows: Gtk.ListBoxRow[] = []
  for (let child = list.get_first_child(); child; child = child.get_next_sibling()) {
    if (child instanceof Gtk.ListBoxRow) rows.push(child)
  }
  return rows
}

const titles = (list: Gtk.Widget) => rowsOf(list).map((row) => (row as Adw.PreferencesRow).title)

/** A list of words over a row that is always there. */
export function openList(first: string) {
  Adw.init()
  const list = new Gtk.ListBox()
  list.append(new Adw.ButtonRow({ title: '+' }))
  let made = 0
  const rows = new KeptRows<string>(
    () => list,
    (word) => word[0],
    (word) => {
      made += 1
      const widget = new Adw.ActionRow({ title: word, activatable: true })
      return { widget, show: (next) => widget.set_title(next) }
    },
  )
  const window = new Adw.Window({ content: list, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const show = (words: string) => {
    rows.show(words ? words.split(' ') : [])
    settle()
  }
  show(first)
  return {
    show,
    titles: () => titles(list),
    made: () => made,
    focusOn: (id: string) => {
      rows.widget(id)?.grab_focus()
      settle()
    },
    focused: () => (window.get_focus() as Adw.PreferencesRow | null)?.title ?? null,
    close: () => window.destroy(),
  }
}

/** Which rows leave the list, and come back, while `after` is shown instead of `before`. */
export function moved(before: string, after: string): string[] {
  const list = new Gtk.ListBox()
  const rows = new KeptRows<string>(
    () => list,
    (id) => id,
    (id) => ({ widget: new Adw.ActionRow({ title: id }), show: () => {} }),
  )
  rows.show([...before])
  const seen: string[] = []
  const watched = rowsOf(list).map((row) => {
    const id = row.connect('notify::parent', () => {
      if (!row.get_parent()) seen.push((row as Adw.ActionRow).title)
    })
    return () => row.disconnect(id)
  })
  rows.show([...after])
  for (const stop of watched) stop()
  if (titles(list).join('') !== after) throw new Error(`shows ${titles(list).join('')}, not ${after}`)
  return seen
}

/** A friend uses the flag somewhere else, and renames it, while its row is open. */
export function flagAcrossAFriendsEdit() {
  Adw.init()
  const usage = (key: string): FlagUsageRow => ({
    key,
    ownerKind: 'thing',
    ownerName: key,
    mapName: null,
    link: null,
    access: 'read',
  })
  const flag = (name: string, usages: string[]): FlagRow => ({
    id: 'f',
    name,
    kind: 'yes-no',
    isListed: true,
    isOwn: false,
    usages: usages.map(usage),
  })
  const renamed: string[] = []
  const callbacks = { onOpen: () => {}, onRemove: () => {}, onRename: (row: FlagRow) => renamed.push(row.name) }
  const row = new FlagListRow(flag('Old', ['Sign']), callbacks)
  row.widget.set_expanded(true)
  const rename = findRow(row.widget, 'Rename') as Adw.ButtonRow
  const inside = rename.get_parent() as Gtk.ListBox
  const [sign] = rowsOf(inside)
  row.show(flag('New', ['Chest', 'Sign']))
  rename.emit('activated')
  return {
    open: row.widget.get_expanded(),
    inside: rowsOf(inside)
      .filter((r) => r.get_visible())
      .map((r) => (r as Adw.PreferencesRow).title),
    signStays: rowsOf(inside)[1] === sign,
    renamed,
  }
}

function findRow(widget: Gtk.Widget, title: string): Gtk.Widget | null {
  if (widget instanceof Adw.PreferencesRow && widget.title === title) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = findRow(child, title)
    if (hit) return hit
  }
  return null
}

/** The credits of the Game page before and after a friend adds somebody above. */
export function creditsAcrossAFriendsEdit() {
  Adw.init()
  const view = new GameView()
  const credit = (id: string): CreditEntry => ({ id, name: id, role: 'art' }) as CreditEntry
  view._setCredits([credit('Mira')])
  const list = view._add_credit_row.get_parent() as Gtk.ListBox
  const [mira] = rowsOf(list)
  view._setCredits([credit('Ben'), credit('Mira')])
  return { titles: titles(list), stays: rowsOf(list)[1] === mira }
}
