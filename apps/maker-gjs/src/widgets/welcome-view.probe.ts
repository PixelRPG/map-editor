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

const game = (name: string): RecentProjectEntry => ({
  path: `/games/${name}/game-project.json`,
  name,
  caption: '',
  openedAt: 1,
  missing: false,
  shared: false,
})

function openView() {
  Adw.init()
  const view = new WelcomeView()
  // The first is the big card, the others are rows.
  view.setRecentProjects([game('Mine'), game('Also mine')])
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
