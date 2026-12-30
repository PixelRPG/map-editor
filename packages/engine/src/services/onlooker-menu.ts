import type { MenuPage } from '../types/MenuPage.ts'

/** What the ids of all pages begin with that somebody sees who looks on, when the run is held up. */
export const LOOKS_ON_PAGE = 'looks-on'
/** The row on such a page that leads to the own menu: a finger finds no pause button there. */
export const MENU_ROW = 'menu'

export type HoldPage = 'over' | 'title' | 'pause' | 'question' | 'moment'

/** While the others pause, or nothing is heard of them, everybody may look into their bag, or leave. */
const GIVES_WAY: ReadonlySet<HoldPage> = new Set(['pause', 'question', 'moment'])

export function holdPageId(by: HoldPage): string {
  return `${LOOKS_ON_PAGE}-${by}`
}

/** Whether somebody's own menu goes before the page that says `by`. */
export function givesWay(by: HoldPage): boolean {
  return GIVES_WAY.has(by)
}

/** Whether the own menu may open now that `page` is on the screen, `null` for none. */
export function canOpenOver(page: MenuPage | null): boolean {
  return page === null || [...GIVES_WAY].some((by) => holdPageId(by) === page.id)
}
