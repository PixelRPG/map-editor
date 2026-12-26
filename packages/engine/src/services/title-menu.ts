import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { OPTIONS_ROW, QUIT_ROW } from './menu-build.ts'
import { MENU_WORDS } from './menu-words.ts'
import { OPTION_WORDS } from './options-words.ts'
import { type OfferedSaves, offerRows } from './save-offer-menu.ts'

/*
 * The title page, as plain data. What its rows do is in `TitleSystem`. Design:
 * `docs/concepts/runtime-modes.md` § The title page.
 */

export const TITLE_PAGE = 'title'
export const NEW_GAME_ROW = 'new-game'
export const CREDITS_ROW = 'credits'

/** What the title page is drawn from. */
export interface TitleMenuInput extends OfferedSaves {
  /** What the project is called. */
  readonly name: LocalizedText
  /** There is something to choose. */
  readonly options?: boolean
  /** The game says who made it. */
  readonly credits?: boolean
  /** The host has somewhere to go to. */
  readonly quit?: boolean
}

/** How a game begins. */
export function titlePage({ name, options, credits, quit, ...saves }: TitleMenuInput): MenuPage {
  const rows: MenuRow[] = [{ id: NEW_GAME_ROW, label: MENU_WORDS.newGame }]
  if (options) rows.push({ id: OPTIONS_ROW, label: OPTION_WORDS.options })
  if (credits) rows.push({ id: CREDITS_ROW, label: MENU_WORDS.credits })
  if (quit) rows.push({ id: QUIT_ROW, label: MENU_WORDS.quit })
  return { id: TITLE_PAGE, title: name, rows: offerRows(saves, rows), cursor: 0, comesByItself: true }
}
