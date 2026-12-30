/** The widget half of `game-for-several.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gio from '@girs/gio-2.0'
import Gtk from '@girs/gtk-4.0'
import { GAME_UI } from '@pixelrpg/engine'
import { SceneEditor } from '@pixelrpg/gjs'

import { buildGameRulesModel } from '../services/game-rules-model.ts'
import { AtlasView } from './atlas-view.ts'
import { GameView } from './game-view.ts'

export { hasDisplay } from './display.probe.ts'

const ABOUT_IT = /^(Play|Make|Together)\b/

function* entriesOf(menu: Gio.MenuModel): Generator<string> {
  for (let i = 0; i < menu.get_n_items(); i++) {
    const label = menu.get_item_attribute_value(i, 'label', null)?.unpack()
    if (typeof label === 'string') yield label
    for (const link of ['section', 'submenu']) {
      const inner = menu.get_item_link(i, link)
      if (inner) yield* entriesOf(inner)
    }
  }
}

/** Every word somebody could read under `widget`: labels, tooltips and the entries of menus. */
function* wordsUnder(widget: Gtk.Widget): Generator<string> {
  if (!widget.get_visible()) return
  if (widget instanceof Gtk.Label) yield widget.get_text()
  const tooltip = widget.get_tooltip_text()
  if (tooltip) yield tooltip
  const menu = widget instanceof Gtk.MenuButton ? widget.get_menu_model() : null
  if (menu) yield* entriesOf(menu)
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* wordsUnder(child)
}

const wordsOf = (widget: Gtk.Widget): string[] =>
  [...new Set([...wordsUnder(widget)].filter((words) => ABOUT_IT.test(words)))].sort()

/** What the World, the Game page and a map say of playing and building together, for each of `numbers` in turn. */
export function wordsForPlayers(numbers: readonly number[]) {
  Adw.init()
  const [atlas, game, editor] = [new AtlasView(), new GameView(), new SceneEditor()]
  return numbers.map((players) => {
    atlas.setPlayers(players)
    game.setPlayers(players)
    game._setGameRules(
      buildGameRulesModel({ project: { gameSystems: { [GAME_UI]: { enabled: true, config: { players } } } } }),
    )
    editor.players = players
    return {
      world: wordsOf(atlas),
      game: wordsOf(game),
      map: wordsOf(editor),
    }
  })
}
