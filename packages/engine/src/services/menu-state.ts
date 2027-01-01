import type { Scene } from 'excalibur'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import type { MenuPage } from '../types/MenuPage.ts'
import { SessionState } from '../utils/session-state.ts'
import { isRunPaused } from './run-pause.ts'
import { areToolsHere } from './runtime-mode.ts'

/** The page the player sees and moves on. */
export function topMenuPage({ stack }: MenuStateComponent): MenuPage {
  return stack[stack.length - 1]
}

/** Open a menu with `page`, in place of one that is open. The run stands still until it is closed. */
export function openMenu(scene: Scene, page: MenuPage): void {
  // The menu first: it has to see what is held down before the pause lets go of it.
  SessionState.set(scene, new MenuStateComponent([page]))
  if (!isRunPaused(scene)) SessionState.set(scene, new PausedComponent(false))
}

/**
 * Open a menu with `page` and let the run go on behind it: another device leads it, and
 * nobody there waits for somebody who looks into their bag. A pause of the leader stays one.
 */
export function openMenuOverRun(scene: Scene, page: MenuPage): void {
  SessionState.set(scene, new MenuStateComponent([page], true))
}

/** Whether a menu is open that does not stop the run ({@link openMenuOverRun}). */
export function isMenuOverRun(scene: Scene): boolean {
  return SessionState.get(scene, MenuStateComponent)?.isOverRun === true
}

/**
 * Whether what the player presses and touches is not for the game: it is paused, or a menu is
 * open over it. The hero stands then, and there is nothing on the map to tap. Whoever builds has
 * no such menu: their hands are for the map, also while its world stands still.
 */
export function areHandsTaken(scene: Scene): boolean {
  return !areToolsHere(scene) && (isRunPaused(scene) || isMenuOverRun(scene))
}

/** Hear when such a menu opens and closes, but not of its pages. */
export function whenMenuOverRunTurns(scene: Scene, heard: () => void): () => void {
  let was = isMenuOverRun(scene)
  return SessionState.subscribe(scene, MenuStateComponent, (menu) => {
    const is = menu?.isOverRun === true
    if (is === was) return
    was = is
    heard()
  })
}

/** Have the menu that is open over the run on `from` open on `to` as well, on the same page and row. */
export function handOnMenuOverRun(to: Scene, from: Scene): void {
  const menu = SessionState.get(from, MenuStateComponent)
  if (menu?.isOverRun) SessionState.set(to, new MenuStateComponent(menu.stack, true))
}

/** Put `page` on the open menu. `false` where none is open. */
export function pushMenuPage(scene: Scene, page: MenuPage): boolean {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (!menu) return false
  restack(scene, menu, [...menu.stack, page])
  return true
}

/**
 * Put `page` in place of the one with the same id, also below another one,
 * with the cursor on the row it was on. `false` where that page is not open.
 */
export function replaceMenuPage(scene: Scene, page: MenuPage): boolean {
  const menu = SessionState.get(scene, MenuStateComponent)
  const last = menu?.stack.find(({ id }) => id === page.id)
  if (!menu || !last) return false
  const next = onSameRow(page, last)
  const stack = menu.stack.map((open) => (open === last ? next : open))
  restack(scene, menu, stack)
  return true
}

/**
 * Build the open pages again, wherever they are on the stack, each with the
 * cursor on the row it was on. `build` answers `null` for a page that stays.
 */
export function rebuildMenuPages(scene: Scene, build: (open: MenuPage) => MenuPage | null): void {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (!menu) return
  const stack = menu.stack.map((old) => {
    const page = build(old)
    // One that says the same stays, with the finger that is down on it.
    return page && !saysTheSame(page, old) ? onSameRow(page, old) : old
  })
  if (stack.some((page, i) => page !== menu.stack[i])) restack(scene, menu, stack)
}

function saysTheSame(page: MenuPage, old: MenuPage): boolean {
  return JSON.stringify({ ...page, cursor: 0 }) === JSON.stringify({ ...old, cursor: 0 })
}

/** `page` with the cursor on the row it is on in `last`, or where that row was. */
function onSameRow(page: MenuPage, last: MenuPage): MenuPage {
  const row = page.rows.findIndex(({ id }) => id === last.rows[last.cursor]?.id)
  page.cursor = row >= 0 ? row : Math.min(last.cursor, page.rows.length - 1)
  return page
}

/** Put `page` in the place of the top one, as the next of a row of pages. `false` where no menu is open. */
export function turnMenuPage(scene: Scene, page: MenuPage): boolean {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (!menu) return false
  restack(scene, menu, [...menu.stack.slice(0, -1), page])
  return true
}

/** Back to the page below, on the row it was left on. `false` on the lowest page. */
export function popMenuPage(scene: Scene): boolean {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (!menu || menu.stack.length < 2) return false
  restack(scene, menu, menu.stack.slice(0, -1))
  return true
}

/**
 * Close the menu with all its pages; with `lowest` only the one that began with
 * that page. The run goes on, unless the player had paused it.
 */
export function closeMenu(scene: Scene, lowest?: string): void {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (!menu || (lowest !== undefined && menu.stack[0].id !== lowest)) return
  SessionState.unset(scene, MenuStateComponent)
  if (menu.isOverRun) return
  if (SessionState.get(scene, PausedComponent)?.byPlayer === false) SessionState.unset(scene, PausedComponent)
}

function restack(scene: Scene, menu: MenuStateComponent, stack: readonly MenuPage[]): void {
  menu.stack = stack
  menu.revision++
  SessionState.notifyMutation(scene, menu)
}
