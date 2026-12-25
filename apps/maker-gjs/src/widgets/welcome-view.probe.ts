/** The widget half of `welcome-view.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import '@gjsify/dom-elements/register'

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { MapPreview } from '@pixelrpg/gjs'
import type { RecentProjectEntry } from '../services/recent-projects.ts'
import { WelcomeView } from './welcome-view.ts'

export { hasDisplay } from './display.probe.ts'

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
  view.setRecentProjects([game('Mine', true), game('Also mine', true), game('Elsewhere', false)])
  return view
}

/** The parts of the column from top to bottom, the ones under test only. */
export function order(): string[] {
  const { _continue_slot, _recents_section, _templates_wrap } = openView()
  const names = new Map<Gtk.Widget, string>([
    [_continue_slot, 'continue'],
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

/** What a row shows of a name that would be markup. */
export function rowTitle(name: string): string {
  const view = new WelcomeView()
  view.setRecentProjects([game('First', true), game(name, true)])
  const row = view._recents_list.get_row_at_index(0) as Adw.ActionRow
  return row.useMarkup ? 'read as markup' : row.title
}
