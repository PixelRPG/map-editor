import type { Scene } from 'excalibur'
import type { GameEnding } from '../components/game-over-state.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { endingWords } from '../services/credits-pages.ts'
import { closeMenu, isMenuOverRun, openMenu, topMenuPage } from '../services/menu-state.ts'
import { MENU_WORDS, theyChoose, theyDecide, theyPaused } from '../services/menu-words.ts'
import { givesWay, holdPageId, MENU_ROW } from '../services/onlooker-menu.ts'
import { drawTitleBackdrop, eraseTitleBackdrop, type TitleBackdrop } from '../services/title-backdrop.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { SessionState } from '../utils/session-state.ts'

/** What holds the picture up at somebody who looks on. There is nothing for them to decide: the one button there may be leads to their own menu. */
export type Holds =
  | { readonly by: 'over'; readonly ending: GameEnding | null }
  | { readonly by: 'title' | 'pause' | 'question' | 'moment' }

const BLACK = '#000000'

/** The page for `holds`. One per scene; whoever is done with the scene is done with this. */
export class OnlookerPages {
  private shown: string | null = null
  private backdrop: TitleBackdrop | null = null
  /** The run stands still behind the own menu because it does at the leader's. */
  private isStill = false

  /** `leader`: what the one is called who leads the run. */
  constructor(
    private readonly on: Scene,
    private readonly leader?: string,
  ) {}

  /** Call it in every frame: it also keeps the backdrop as large as the screen. */
  show(holds: Holds | null, say: (text: LocalizedText) => string): void {
    const scene = this.on
    if (isMenuOverRun(scene) && (!holds || givesWay(holds.by))) {
      this.waitBehindMenu(holds !== null)
      return
    }
    if (this.isStill && !holds) SessionState.unset(scene, PausedComponent)
    this.isStill = false
    const id = holds && holdPageId(holds.by)
    if (id !== this.shown) {
      if (this.shown) closeMenu(scene, this.shown)
      if (this.backdrop) eraseTitleBackdrop(this.backdrop)
      this.backdrop = null
      this.shown = id
    }
    if (!holds || !id) return
    const menu = SessionState.get(scene, MenuStateComponent)
    if (!menu || topMenuPage(menu).id !== id) openMenu(scene, pageOf(id, holds, say, this.leader))
    const isDark = holds.by === 'over' && holds.ending !== null
    if (isDark || holds.by === 'title') {
      this.backdrop = drawTitleBackdrop(scene, null, this.backdrop, isDark ? BLACK : undefined)
    }
  }

  /** The own menu goes first. What the run does behind it stays as the leader has it. */
  private waitBehindMenu(isHeld: boolean): void {
    // Its page has gone with the menu, but not the pause that came with it.
    if (this.shown) this.isStill = true
    this.shown = null
    if (this.backdrop) eraseTitleBackdrop(this.backdrop)
    this.backdrop = null
    if (isHeld === this.isStill) return
    this.isStill = isHeld
    if (isHeld) SessionState.set(this.on, new PausedComponent(false))
    else SessionState.unset(this.on, PausedComponent)
  }
}

function pageOf(id: string, holds: Holds, say: (text: LocalizedText) => string, leader?: string): MenuPage {
  switch (holds.by) {
    case 'pause':
      return withMenu(page(id, MENU_WORDS.paused, [theyPaused(leader)]))
    case 'question':
      return withMenu(page(id, undefined, [MENU_WORDS.oneMore, MENU_WORDS.goesOnSoon]))
    case 'title':
      return page(id, undefined, [theyChoose(leader)])
    case 'moment':
      return withMenu(page(id, undefined, [MENU_WORDS.oneMoment]))
    case 'over': {
      const { ending } = holds
      if (!ending) return page(id, MENU_WORDS.gameOver, [theyDecide(leader)])
      return page(id, undefined, [...endingWords(say(ending.text)), theyDecide(leader)])
    }
  }
}

/** With the way to the own menu, for whoever has no key for it. */
function withMenu({ rows, onward: _, ...page }: MenuPage): MenuPage {
  return { ...page, rows: [...rows, { id: MENU_ROW, label: MENU_WORDS.menu }], cursor: rows.length }
}

function page(id: string, title: LocalizedText | undefined, words: readonly LocalizedText[]): MenuPage {
  const rows = words.map((label, i): MenuRow => ({ id: `text-${i}`, label, kind: 'text' }))
  // Leads nowhere, but a tap shows the next lines of a long page.
  return { id, title, rows, onward: rows[rows.length - 1].id, comesByItself: true, cursor: 0 }
}
