/** The widget half of `game-page-when-seen.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { UiSkin } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { checkupInBits, gameLists } from '../services/game-checkup.ts'
import type { GameController } from '../services/game-controller.ts'
import type { GameSection } from '../services/game-section.ts'
import { NO_ANSWERS } from '../services/reach/walk-answers.ts'
import { countCalls } from './count-calls.probe.ts'
import { openGame } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

interface Page extends Gtk.Widget {
  readonly _game_rules: Gtk.Widget
  readonly _checkup_list: Gtk.ListBox
  readonly _checkup_clear: Gtk.Widget
  readonly _left_list: Gtk.ListBox
  readonly _look_section: Gtk.Widget & { readonly _model: { readonly skin?: UiSkin } | null }
}

function rowsIn(root: Gtk.Widget): Adw.ExpanderRow[] {
  if (root instanceof Adw.ExpanderRow) return [root]
  const rows: Adw.ExpanderRow[] = []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) rows.push(...rowsIn(child))
  return rows
}

/** The example on its first page, and what the sections of the Game page have in them. */
export async function openExample() {
  const { parts, ask, close } = await openGame(undefined, undefined, false)
  const store = parts._projectStore
  const { _game_view: page, _gameCtl: controller } = parts as unknown as { _game_view: Page; _gameCtl: GameController }
  const open = (section: GameSection) => ask('game-section', section)
  return {
    store,
    close,
    open,
    openPage: () => ask('mode', 'game'),
    /** What `run` makes the page do, before it returns. */
    counted(run: () => void) {
      const counts: Record<string, number> = {}
      const stops = [
        countCalls(page, '_setGameRules', 'rules', counts),
        countCalls(page._look_section, 'setLook', 'look', counts),
        countCalls(page, '_setCheckup', 'checkup', counts),
        countCalls(store, 'setGameSystemConfig', 'edits of a rule', counts),
        countCalls(store, 'setUi', 'edits of the look', counts),
      ]
      run()
      for (const stop of stops) stop()
      return counts
    },
    /** Each rule by its name, and whether it is on. */
    rules: () => Object.fromEntries(rowsIn(page._game_rules).map((row) => [row.title, row.enableExpansion])),
    skin: () => page._look_section._model?.skin?.base,
    saysWhatItFound: () => page._checkup_list.visible || page._checkup_clear.visible,
    /** Waits until the Checkup is made, though nobody has asked for it. */
    async checkupIsReady(): Promise<boolean> {
      const { _checkup } = controller as unknown as { _checkup: { readonly _made: unknown } | null }
      await until(() => !!_checkup?._made)
      return !!_checkup?._made
    },
    /** In how many bits the window has it made: as one it would hold up a picture of this game. */
    bitsOfTheCheckup(): number {
      const { resource } = store
      if (!resource) return 0
      const lists = gameLists(resource, { soundUsages: store.soundUsages(), locale: 'en' })
      return [...checkupInBits(resource, lists, { walked: NO_ANSWERS, hardToRead: false })].length
    },
  }
}
