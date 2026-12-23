import type { MenuPage } from '../types/MenuPage.ts'

/*
 * One function per page of the game's own menus, from plain values to plain
 * data. The words are here in the languages the game's own words exist in
 * (like `SKIP_LABEL`).
 */

export const PAUSE_PAGE = 'pause'
export const CONTINUE_ROW = 'continue'

/** What a paused run shows. */
export function pauseMenu(): MenuPage {
  return {
    id: PAUSE_PAGE,
    title: { en: 'Paused', de: 'Pause' },
    rows: [{ id: CONTINUE_ROW, label: { en: 'Continue', de: 'Weiter' } }],
    cancel: CONTINUE_ROW,
    cursor: 0,
  }
}
