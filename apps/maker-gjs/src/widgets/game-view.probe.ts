/** The widget half of `game-view.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { FIGHTING } from '../services/hero-kit.ts'
import { buildGameRulesModel } from '../services/game-rules-model.ts'
import { GameView } from './game-view.ts'

export { hasDisplay } from './display.probe.ts'

/** Whether opening a section on a phone puts the cursor into a text. */
export function textFocusAfterOpening(section: 'start' | 'about'): boolean {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  try {
    view.inspectorCollapsed = true
    view.openSection(section)
    while (GLib.MainContext.default().iteration(false)) {
      // Let the page take the keyboard, if it wants to.
    }
    return window.get_focus() instanceof Gtk.Text
  } finally {
    window.destroy()
  }
}

/** Tap the name on About; report the section that is open then. */
export function sectionAfterNameTap(): string {
  Adw.init()
  const view = new GameView()
  view.openSection('about')
  view._about_name_row.emit('activated')
  return view.section
}

function rulesUnder(widget: Gtk.Widget, found: Gtk.Widget[] = []): Gtk.Widget[] {
  if (widget instanceof Adw.ExpanderRow || widget instanceof Adw.ComboRow) found.push(widget)
  else for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) rulesUnder(child, found)
  return found
}

/** A friend turns on `friend` while this person is about to flip `mine`: the switches before and after, and what was reported. */
export function flipWhileAFriendFlips(mine: string, friend: string) {
  Adw.init()
  const view = new GameView()
  const flips: Array<[string, boolean]> = []
  view.bindCallbacks({
    setGameSystemEnabled: (id: string, enabled: boolean) => flips.push([id, enabled]),
    tasks: {},
  } as unknown as Parameters<GameView['bindCallbacks']>[0])
  const model = (on: readonly string[]) =>
    buildGameRulesModel({
      project: { gameSystems: Object.fromEntries(on.map((id) => [id, { enabled: true }])) } as never,
    })
  const before = model([])
  const place = (id: string) => before.switchable.findIndex((rule) => rule.id === id)
  view._setGameRules(before)
  const switches = () => rulesUnder(view._game_rules).filter((row) => row instanceof Adw.ExpanderRow)
  const pressed = switches()[place(mine)] as Adw.ExpanderRow
  view._setGameRules(model([friend]))
  const friendRow = switches()[place(friend)] as Adw.ExpanderRow
  const afterFriend = {
    stays: switches()[place(mine)] === pressed,
    on: friendRow.get_enable_expansion(),
    said: flips.length,
  }
  pressed.set_enable_expansion(true)
  return { ...afterFriend, flips, open: pressed.get_expanded() }
}

/** Whether the row about empty hearts shows, with fighting off, on, and off again. */
export function heartsRowShows(): boolean[] {
  Adw.init()
  const view = new GameView()
  return [false, true, false].map((enabled) => {
    view._setGameRules(buildGameRulesModel({ project: { gameSystems: { [FIGHTING]: { enabled } } } as never }))
    return rulesUnder(view._game_rules).some((row) => row instanceof Adw.ComboRow && row.get_visible())
  })
}
