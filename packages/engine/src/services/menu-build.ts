import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { MENU_WORDS, SAVE_REFUSED } from './menu-words.ts'
import type { SaveRefusal } from './save-refusal.ts'

/*
 * One function per page of the game's own menus, from plain values to plain
 * data. The words are in `menu-words.ts`.
 */

export const PAUSE_PAGE = 'pause'
export const CONTINUE_ROW = 'continue'
export const SAVE_ROW = 'save'
export const QUIT_ROW = 'quit'

export const QUIT_PAGE = 'quit'
export const KEEP_PLAYING_ROW = 'keep-playing'

/** What the player can do from a pause. A row is there only where it does something. */
export interface PauseMenuInput {
  /** Saving works here; `refusal` says why not at this moment. */
  readonly save?: { readonly refusal: SaveRefusal | null }
  /** The host has somewhere to go to when the run ends. */
  readonly quit?: boolean
}

/**
 * What a paused run shows. Built once per pause: what it depends on stands
 * still with the game.
 */
export function pauseMenu({ save, quit }: PauseMenuInput = {}): MenuPage {
  const rows: MenuRow[] = [{ id: CONTINUE_ROW, label: MENU_WORDS.continue }]
  if (save) {
    const disabled = save.refusal ? SAVE_REFUSED[save.refusal] : undefined
    rows.push({ id: SAVE_ROW, label: MENU_WORDS.save, ...(disabled && { disabled }) })
  }
  if (quit) rows.push({ id: QUIT_ROW, label: MENU_WORDS.quit })
  return { id: PAUSE_PAGE, title: MENU_WORDS.paused, rows, cancel: CONTINUE_ROW, cursor: 0 }
}

/**
 * Asks before the run ends. The way back is the lowest row, where "Quit" was
 * on the page below, so a second tap in the same place ends nothing.
 */
export function quitMenu(): MenuPage {
  const rows: MenuRow[] = [
    { id: QUIT_ROW, label: MENU_WORDS.quit },
    { id: KEEP_PLAYING_ROW, label: MENU_WORDS.keepPlaying },
  ]
  return { id: QUIT_PAGE, title: MENU_WORDS.quitQuestion, rows, cancel: KEEP_PLAYING_ROW, cursor: rows.length - 1 }
}
