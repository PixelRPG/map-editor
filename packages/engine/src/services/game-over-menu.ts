import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { MENU_WORDS } from './menu-words.ts'
import { RunHome } from './run-home.ts'
import { type OfferedSaves, offerRows } from './save-offer-menu.ts'
import { NEW_GAME_ROW } from './title-menu.ts'

export const GAME_OVER_PAGE = 'game-over'
export const TO_TITLE_ROW = 'to-title'
export const TRY_AGAIN_ROW = 'try-again'

/** The way on that needs no save, so nobody is ever stuck here. */
const WITHOUT_SAVE: Readonly<Record<RunHome, MenuRow>> = {
  [RunHome.Title]: { id: TO_TITLE_ROW, label: MENU_WORDS.toTitle },
  [RunHome.Game]: { id: NEW_GAME_ROW, label: MENU_WORDS.newGame },
  [RunHome.Map]: { id: TRY_AGAIN_ROW, label: MENU_WORDS.tryAgain },
}

/** What a player reads whose hero has no hit points left. The cursor is on the first way on. */
export function gameOverPage(saves: OfferedSaves, home: RunHome): MenuPage {
  const told: MenuRow = { id: 'told', label: MENU_WORDS.gameOverTold, kind: 'text' }
  return {
    id: GAME_OVER_PAGE,
    title: MENU_WORDS.gameOver,
    rows: [told, ...offerRows(saves, [WITHOUT_SAVE[home]])],
    cursor: 1,
  }
}
