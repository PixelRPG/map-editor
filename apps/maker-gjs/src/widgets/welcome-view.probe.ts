/** The widget half of `welcome-view.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import '@gjsify/dom-elements/register'

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { MapPreview } from '@pixelrpg/gjs'
import type { DiscoveredService } from '../services/lan-discovery-parse.ts'
import type { RecentProjectEntry } from '../services/recent-projects.ts'
import { buildNearbyGameRow } from './nearby-game-row.ts'
import { RecentProjectsDialog } from './recent-projects-dialog.ts'
import { WelcomeView } from './welcome-view.ts'

export { hasDisplay } from './display.probe.ts'

/** Whether `ms` have gone by since this was called. */
function over(ms: number): () => boolean {
  const end = GLib.get_monotonic_time() + ms * 1000
  return () => GLib.get_monotonic_time() >= end
}

/** Let the window work until `isTrue`, for 20 s at most: then what is expected says what is there instead. */
function iterateUntil(isTrue: () => boolean): void {
  const context = GLib.MainContext.default()
  const isLate = over(20_000)
  while (!isTrue() && !isLate()) if (!context.iteration(false)) GLib.usleep(5000)
}

/** Until a page is laid out there is nothing to scroll. */
function canScroll(way: Gtk.Adjustment, px: number): boolean {
  return way.upper - way.page_size >= px
}

// No spec here looks at the live maps, and loading them takes the time of the others.
MapPreview.prototype.loadProject = async () => {}

const game = (name: string, own: boolean): RecentProjectEntry => ({
  path: `/games/${name}/game-project.json`,
  name,
  caption: '',
  openedAt: 1,
  missing: false,
  shared: false,
  own,
})

function menuButtons(root: Gtk.Widget): Gtk.MenuButton[] {
  const found: Gtk.MenuButton[] = []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    if (child instanceof Gtk.MenuButton) found.push(child)
    else found.push(...menuButtons(child))
  }
  return found
}

function openView() {
  Adw.init()
  const view = new WelcomeView()
  // The first is the big card, the others are rows.
  view.setRecentProjects(
    [game('Mine', true), { ...game('Also mine', true), earlier: true }, game('Elsewhere', false)],
    3,
  )
  return view
}

/** The parts of the column from top to bottom, the ones under test only. */
export function order(): string[] {
  const { _continue_slot, _together_section, _recents_section, _templates_wrap } = openView()
  const names = new Map<Gtk.Widget, string>([
    [_continue_slot, 'continue'],
    [_together_section, 'together'],
    [_recents_section, 'recent'],
    [_templates_wrap, 'new'],
  ])
  const seen: string[] = []
  for (let part = _continue_slot.get_parent()?.get_first_child(); part; part = part.get_next_sibling()) {
    const name = names.get(part)
    if (name) seen.push(name)
  }
  return seen
}

/** What each game's menu offers, how large its button is, and what the view says when all of it is chosen. */
export function menus(): { offers: string[][]; finger: boolean; said: string[] } {
  const view = openView()
  const said: string[] = []
  view.connect('game-copy', (_v, path) => void said.push(`copy ${path}`))
  view.connect('game-delete', (_v, path) => void said.push(`delete ${path}`))
  view.connect('game-forget', (_v, path) => void said.push(`forget ${path}`))
  view.connect('game-earlier', (_v, path) => void said.push(`earlier ${path}`))
  const buttons = menuButtons(view._continue_slot).concat(menuButtons(view._recents_list))
  const offers = buttons.map((button) => {
    const model = button.menuModel
    const labels: string[] = []
    for (let i = 0; model && i < model.get_n_items(); i++) {
      labels.push(model.get_item_attribute_value(i, 'label', null)?.get_string()[0] ?? '')
      button.activate_action(model.get_item_attribute_value(i, 'action', null)?.get_string()[0] ?? '', null)
    }
    return labels
  })
  const finger = buttons.every((button) => button.widthRequest >= 44 && button.heightRequest >= 44)
  return { offers, finger, said }
}

/** Go down to the last card, open a game and come back; how far down the first screen stands, before and after. */
export function backFromGame(): { down: number; back: number; onBigCard: boolean } {
  const view = openView()
  const pages = new Adw.ViewStack()
  pages.add_named(view, 'first')
  pages.add_named(new Gtk.Label({ label: 'a game' }), 'game')
  const window = new Gtk.Window({ child: pages, default_width: 360, default_height: 640 })
  window.present()
  const way = view._scroller.get_vadjustment()
  // Real time: GTK scrolls to a focus over some frames.
  const settle = () => iterateUntil(over(500))
  iterateUntil(() => canScroll(way, 1))
  settle()
  view._open_button.grab_focus()
  settle()
  way.set_value(way.get_upper())
  const down = way.get_value()
  pages.set_visible_child_name('game')
  settle()
  view.setRecentProjects([game('Island', true), game('Mine', true)], 2)
  pages.set_visible_child_name('first')
  settle()
  const back = way.get_value()
  const onBigCard = window.get_focus()?.is_ancestor(view._continue_slot) ?? false
  window.destroy()
  return { down, back, onBigCard }
}

/** How far the cards for a new game move in the window when one game nearby is found, then a second, and when both are gone. */
export function movedByNearby(): number[] {
  const view = openView()
  const window = new Gtk.Window({ child: view, default_width: 360, default_height: 640 })
  window.present()
  // Nothing is to move: what moves late would do so by then.
  const settle = () => iterateUntil(over(300))
  iterateUntil(() => canScroll(view._scroller.get_vadjustment(), 150))
  settle()
  view._scroller.get_vadjustment().set_value(150)
  settle()
  const top = () => {
    const [, box] = view._templates_wrap.compute_bounds(view)
    return Math.round(box.get_y())
  }
  const before = top()
  const found = (name: string) =>
    view.addDiscoveredService({ name, host: 'laptop.local', address: '', port: 1, txt: { project: name, host: 'Ada' } })
  const moved: number[] = []
  for (const change of [() => found('one'), () => found('two'), () => view.clearDiscoveredServices()]) {
    change()
    settle()
    moved.push(top() - before)
  }
  window.destroy()
  return moved
}

/** What stands there, not what was asked for: markup in it would be gone, or all of it. */
function wordsIn(widget: Gtk.Widget): string[] {
  if (widget instanceof Gtk.Label) return widget.get_mapped() ? [widget.get_text()] : []
  const words: string[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) words.push(...wordsIn(child))
  return words
}

/** What the start page says of a place in a friend's run, and what a press on it does. */
export function keptRun() {
  const view = openView()
  let pressed = 0
  view.connect('run-selected', () => void pressed++)
  const window = new Gtk.Window({ child: view, default_width: 360, default_height: 640 })
  window.present()
  const row = view._kept_run_row
  const look = (run: Parameters<WelcomeView['setKeptRun']>[0]) => {
    view.setKeptRun(run)
    pressed = 0
    // Through the list, as a key does: `activate()` of the row presses one nobody can press, too.
    row.grab_focus()
    view._kept_run_list.emit('activate-cursor-row')
    const isThere = row.get_mapped()
    return isThere ? { says: wordsIn(row).join(' '), pressed, arrow: view._kept_run_arrow.visible } : null
  }
  const seen = [
    look(null),
    look({ who: '<b>Mia', isOver: false }),
    look({ who: 'Mia', isOver: true }),
    look({ who: null, isOver: false }),
    look(null),
  ]
  window.destroy()
  return seen
}

/** What the row of a game somebody shares nearby says. */
export function nearbyRow(host: string): string {
  const service = { name: 'x', host: 'laptop.local', txt: { project: 'Island', host, peers: '1/2' } }
  const row = buildNearbyGameRow(service as unknown as DiscoveredService, () => {})
  return `${row.title}: ${row.subtitle}`
}

/** What the way to all games says, and what it does, when there are `count` and two are in sight. */
export function wayToAllGames(count: number): string | null {
  const view = new WelcomeView()
  view.setRecentProjects([game('First', true), game('Second', true)], count)
  const row = view._recents_list.get_row_at_index(1)
  return row instanceof Adw.ButtonRow ? `${row.title}: ${row.actionName}` : null
}

/** How many of 40 pictures are read when the list of all games is filled, before any of it is in sight. */
export async function picturesReadAtOnce(): Promise<number> {
  const real = MapPreview.prototype.loadProject
  let read = 0
  MapPreview.prototype.loadProject = async () => void read++
  const dialog = new RecentProjectsDialog()
  dialog.setRecentProjects(Array.from({ length: 40 }, (_, i) => game(`Game ${i}`, true)))
  await Promise.resolve()
  MapPreview.prototype.loadProject = real
  return read
}

/** The games that are left of `names` in the list of all of them when `typed` is in its field; `null` without a field. */
export function gamesFound(names: readonly string[], typed: string): string[] | null {
  const dialog = new RecentProjectsDialog()
  dialog.setRecentProjects(names.map((name) => game(name, true)))
  const entry = dialog._search
  if (!entry) return null
  entry.set_text(typed)
  entry.emit('search-changed')
  return dialog._rows.flatMap((row) => (row.get_visible() ? [(row as Adw.ActionRow).title] : []))
}

/** What "New game" in the list of all games asks the window for, and whether it stands before the games. */
export function newGameAmongAll(): { asked: number; isFirst: boolean } {
  const dialog = new RecentProjectsDialog()
  dialog.setRecentProjects([game('Island', true)])
  let asked = 0
  dialog.connect('new-game', () => void asked++)
  dialog._new_game_row.emit('activated')
  const list = dialog._new_game_row.get_ancestor(Gtk.ListBox.$gtype)
  return { asked, isFirst: list?.get_next_sibling() === dialog._recents_list }
}

/** What a row shows of a name that would be markup. */
export function rowTitle(name: string): string {
  const view = new WelcomeView()
  view.setRecentProjects([game('First', true), game(name, true)], 2)
  const row = view._recents_list.get_row_at_index(0) as Adw.ActionRow
  return row.useMarkup ? 'read as markup' : row.title
}
