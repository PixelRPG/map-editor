import type { Scene } from 'excalibur'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import type { MenuPage } from '../types/MenuPage.ts'
import { SessionState } from '../utils/session-state.ts'

/** The page the player sees and moves on. */
export function topMenuPage({ stack }: MenuStateComponent): MenuPage {
  return stack[stack.length - 1]
}

/** Open a menu with `page`, in place of one that is open. */
export function openMenu(scene: Scene, page: MenuPage): void {
  SessionState.set(scene, new MenuStateComponent([page]))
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
 * with the cursor where it was. `false` where that page is not open.
 */
export function replaceMenuPage(scene: Scene, page: MenuPage): boolean {
  const menu = SessionState.get(scene, MenuStateComponent)
  const last = menu?.stack.find(({ id }) => id === page.id)
  if (!menu || !last) return false
  page.cursor = Math.min(last.cursor, page.rows.length - 1)
  const stack = menu.stack.map((open) => (open === last ? page : open))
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
    if (!page) return old
    const same = page.rows.findIndex(({ id }) => id === old.rows[old.cursor]?.id)
    page.cursor = same >= 0 ? same : Math.min(old.cursor, page.rows.length - 1)
    return page
  })
  if (stack.some((page, i) => page !== menu.stack[i])) restack(scene, menu, stack)
}

/** Back to the page below, on the row it was left on. `false` on the lowest page. */
export function popMenuPage(scene: Scene): boolean {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (!menu || menu.stack.length < 2) return false
  restack(scene, menu, menu.stack.slice(0, -1))
  return true
}

/** Close the menu with all its pages; with `lowest` only the one that began with that page. */
export function closeMenu(scene: Scene, lowest?: string): void {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (menu && (lowest === undefined || menu.stack[0].id === lowest)) SessionState.unset(scene, MenuStateComponent)
}

function restack(scene: Scene, menu: MenuStateComponent, stack: readonly MenuPage[]): void {
  menu.stack = stack
  menu.revision++
  SessionState.notifyMutation(scene, menu)
}
