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

/** Put `page` in place of the one on top, with the cursor where it was. `false` where no menu is open. */
export function replaceMenuPage(scene: Scene, page: MenuPage): boolean {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (!menu) return false
  page.cursor = Math.min(topMenuPage(menu).cursor, page.rows.length - 1)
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
