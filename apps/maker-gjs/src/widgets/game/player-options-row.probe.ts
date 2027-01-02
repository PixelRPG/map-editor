/**
 * The widget half of `player-options-row.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import { paintBaseSkin, resolveUiSkin } from '@pixelrpg/engine'

import { lookChoices } from '../../services/look-page.model.ts'
import { lookScreenModel } from '../../services/look-screen.model.ts'
import type { PlayerOptionsSummary } from '../../services/player-options-summary.model.ts'
import { lettersOn } from '../../services/skin-check.ts'
import { GameView, type GameViewModel } from '../game-view.ts'

export { hasDisplay } from '../display.probe.ts'

/** An empty game. */
export function model(playerOptions: PlayerOptionsSummary): GameViewModel {
  const skin = resolveUiSkin(undefined)
  const drawn = { skin, picture: paintBaseSkin(skin) }
  return {
    title: { isOn: true, picture: null, drawings: [] },
    name: 'Probe',
    author: '',
    version: '',
    description: '',
    tileSize: 16,
    path: '',
    gameRules: () => ({ players: 1, heartsEmpty: null, switchable: [], alwaysOn: [] }),
    checkup: () => [],
    startMap: null,
    hero: null,
    moreHeroes: [],
    maps: [],
    characters: [],
    projectResource: null,
    credits: [],
    languages: [],
    playerOptions,
    look: {
      skin: undefined,
      choices: lookChoices(undefined),
      drawn,
      letters: lettersOn(drawn),
      screen: lookScreenModel({}, 16),
    },
    flags: [],
    items: [],
    routines: [],
    sounds: { own: [], roles: { hit: '', step: '', door: '', words: '' }, isOn: true },
    tasks: {
      project: '',
      tasks: [],
      languages: { default: 'en', others: [], plain: 'en' },
      isOn: false,
      neverDone: () => [],
    },
  }
}

export function openGamePage() {
  const view = new GameView()
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720, content: view })
  window.present()
  return {
    row: view._player_options_row,
    show: (playerOptions: PlayerOptionsSummary) => {
      view.setData(model(playerOptions))
      const context = GLib.MainContext.default()
      for (let i = 0; i < 200 && context.iteration(false); i++);
    },
    close: () => window.destroy(),
  }
}
