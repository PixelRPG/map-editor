/** The widget half of `more-heroes-rows.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { GameView, type GameViewCallbacks } from '../game-view.ts'
import type { HeroOption } from './game-dialogs.ts'
import { model } from './player-options-row.probe.ts'

export { hasDisplay } from '../display.probe.ts'

const CAST: readonly HeroOption[] = [
  { id: 'mia', name: 'Mia' },
  { id: 'bo', name: 'Bo' },
]

/** What the dialogs of the platform answer after they have closed. */
function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 400 && context.iteration(false); i++);
}

function rowsIn(widget: Gtk.Widget): Adw.ActionRow[] {
  const found: Adw.ActionRow[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    if (child instanceof Adw.ActionRow) found.push(child)
    else found.push(...rowsIn(child))
  }
  return found
}

/** The Start page of a game for one more than `moreHeroes`: its rows, and what a choice behind one reports. */
export function startPage(moreHeroes: readonly (HeroOption | null)[]) {
  Adw.init()
  const chosen: [player: number, id: string | null][] = []
  const view = new GameView()
  view.bindCallbacks({
    setMoreHero: (player: number, id: string | null) => chosen.push([player, id]),
    testLocale: () => null,
    tasks: {},
    sounds: { refOptions: () => ({}) },
  } as unknown as GameViewCallbacks)
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720, content: view })
  window.present()
  view.setData({ ...model({ always: [], touch: [] }), characters: CAST, moreHeroes })
  settle()
  const rows = [view._player_2_row, view._player_3_row, view._player_4_row]
  return {
    chosen,
    shown: () => rows.filter((row) => row.visible).map((row) => [row.title, row.subtitle]),
    /** Open the choice of `player`; answers its rows, and takes the one at `place`. */
    choose(player: number, place: number): string[] {
      rows[player - 2].emit('activated')
      settle()
      const dialog = window.get_visible_dialog()
      const choices = dialog ? rowsIn(dialog) : []
      const titles = choices.map(({ title }) => title)
      choices[place]?.emit('activated')
      settle()
      return titles
    },
    close: () => window.destroy(),
  }
}
