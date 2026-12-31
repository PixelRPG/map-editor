import { AskStateComponent } from '../components/ask-state.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import type { Engine } from '../engine.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { optionsOpen } from '../services/ask-state.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { playedText } from '../types/data/LocalizedText.ts'
import { SessionState } from '../utils/session-state.ts'

/** What waits for the player: a question of somebody, or a page of the menu. */
export interface Choice {
  readonly kind: 'question' | 'page'
  /** Which page it is; `null` for a question. */
  readonly page: string | null
  readonly rows: readonly { readonly id: string; readonly label: string; readonly isButton: boolean }[]
  readonly canLeave: boolean
}

/** What waits to be chosen on that map, once its answers are on the screen. */
export function openChoice(scene: MapScene, engine: Engine): Choice | null {
  return pageOf(scene, engine) ?? questionOf(scene)
}

/** The row a confirm would take now, -1 where nothing is open. */
export function highlightedRow(scene: MapScene): number {
  const menu = SessionState.get(scene, MenuStateComponent)
  return menu ? topMenuPage(menu).cursor : (SessionState.get(scene, AskStateComponent)?.highlight ?? -1)
}

function questionOf(scene: MapScene): Choice | null {
  const [ask, box] = [SessionState.get(scene, AskStateComponent), SessionState.get(scene, DialogueStateComponent)]
  if (!ask || !box || !optionsOpen(box)) return null
  const rows = ask.ids.map((id, i) => ({ id, label: ask.labels[i], isButton: true }))
  return { kind: 'question', page: null, rows, canLeave: ask.cancelIndex !== null }
}

function pageOf(scene: MapScene, { gameProjectResource, playLocale }: Engine): Choice | null {
  const menu = SessionState.get(scene, MenuStateComponent)
  if (!menu) return null
  const page = topMenuPage(menu)
  const rows = page.rows.map(({ id, label, kind, disabled }) => ({
    id,
    label: playedText(label, gameProjectResource?.data?.languages, playLocale),
    isButton: kind !== 'text' && disabled === undefined,
  }))
  return { kind: 'page', page: page.id, rows, canLeave: page.cancel !== undefined || menu.stack.length > 1 }
}
