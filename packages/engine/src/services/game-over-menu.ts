import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { BACK_ROW } from './menu-build.ts'
import { MENU_WORDS } from './menu-words.ts'
import { RunHome } from './run-home.ts'
import { CONTINUE_GAME_ROW, type OfferedSaves, offerRows } from './save-offer-menu.ts'
import { NEW_GAME_ROW } from './title-menu.ts'

export const GAME_OVER_PAGE = 'game-over'
export const TO_TITLE_ROW = 'to-title'
export const TRY_AGAIN_ROW = 'try-again'
export const BEGIN_ANEW_PAGE = 'begin-anew'

const ANEW: MenuRow = { id: NEW_GAME_ROW, label: MENU_WORDS.fromTheStart }

/** The ways on that need no save, so nobody is ever stuck here. */
const WITHOUT_SAVE: Readonly<Record<RunHome, readonly MenuRow[]>> = {
  [RunHome.Title]: [ANEW, { id: TO_TITLE_ROW, label: MENU_WORDS.toTitle }],
  [RunHome.Game]: [ANEW],
  [RunHome.Map]: [{ id: TRY_AGAIN_ROW, label: MENU_WORDS.fromTheStart }],
}

/**
 * What a player reads whose hero has no hit points left. `saves` are those of this
 * playthrough. The cursor is on the
 * first way on. Going on from a save says only that it is the last one: they were
 * playing a moment ago, so where it was and how long are no question here.
 */
export function gameOverPage(saves: OfferedSaves, home: RunHome): MenuPage {
  const told: MenuRow = { id: 'told', label: MENU_WORDS.gameOverTold, kind: 'text' }
  const rows = offerRows(saves, WITHOUT_SAVE[home]).map((row) => (row.id === CONTINUE_GAME_ROW ? short(row) : row))
  return {
    id: GAME_OVER_PAGE,
    title: MENU_WORDS.gameOver,
    rows: [told, ...rows],
    cursor: 1,
    comesByItself: true,
  }
}

/**
 * The question before `row` begins anew, or `null` where no save is left behind.
 * The three saves of the player stay; the game's own is written over at the next door.
 */
export function beginAnewPage({ slots }: OfferedSaves, row: string): MenuPage | null {
  const saved = (slots ?? []).filter(({ kind }) => kind === 'ok')
  if (saved.length === 0) return null
  const told: MenuRow = { id: 'told', label: MENU_WORDS.anewLoses, kind: 'text' }
  const rows: MenuRow[] = [
    ...(saved.some(({ slotId }) => slotId === 'auto') ? [told] : []),
    { id: row, label: MENU_WORDS.fromTheStart },
    { id: BACK_ROW, label: MENU_WORDS.back },
  ]
  return { id: BEGIN_ANEW_PAGE, title: MENU_WORDS.anewQuestion, rows, cancel: BACK_ROW, cursor: rows.length - 1 }
}

/** Only what the player has to know before they pick it stays: that a newer version made the save, that it is loading. */
function short({ details = [], ...continueRow }: MenuRow): MenuRow {
  const row = { ...continueRow, label: MENU_WORDS.fromLastSave }
  if (details.some(({ text }) => text === MENU_WORDS.oneMoment)) return { ...row, label: MENU_WORDS.oneMoment }
  const newer = details.filter(({ text }) => text === MENU_WORDS.saveNewer)
  return newer.length > 0 ? { ...row, details: newer } : row
}
