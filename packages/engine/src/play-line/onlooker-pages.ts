import type { Scene } from 'excalibur'
import type { GameEnding } from '../components/game-over-state.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { endingWords } from '../services/credits-pages.ts'
import { closeMenu, openMenu, topMenuPage } from '../services/menu-state.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { drawTitleBackdrop, eraseTitleBackdrop, type TitleBackdrop } from '../services/title-backdrop.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { SessionState } from '../utils/session-state.ts'

/** What holds the picture up at somebody who looks on. None has a button: there is nothing for them to decide. */
export type Holds =
  | { readonly by: 'over'; readonly ending: GameEnding | null }
  | { readonly by: 'title' | 'pause' | 'question' | 'moment' }

const PAGE = 'looks-on'
const BLACK = '#000000'

/** The page for `holds`. One per scene; whoever is done with the scene is done with this. */
export class OnlookerPages {
  private shown: string | null = null
  private backdrop: TitleBackdrop | null = null

  constructor(private readonly on: Scene) {}

  /** Call it in every frame: it also keeps the backdrop as large as the screen. */
  show(holds: Holds | null, say: (text: LocalizedText) => string): void {
    const scene = this.on
    const id = holds && `${PAGE}-${holds.by}`
    if (id !== this.shown) {
      if (this.shown) closeMenu(scene, this.shown)
      if (this.backdrop) eraseTitleBackdrop(this.backdrop)
      this.backdrop = null
      this.shown = id
    }
    if (!holds || !id) return
    const menu = SessionState.get(scene, MenuStateComponent)
    if (!menu || topMenuPage(menu).id !== id) openMenu(scene, pageOf(id, holds, say))
    const isDark = holds.by === 'over' && holds.ending !== null
    if (isDark || holds.by === 'title') {
      this.backdrop = drawTitleBackdrop(scene, null, this.backdrop, isDark ? BLACK : undefined)
    }
  }
}

function pageOf(id: string, holds: Holds, say: (text: LocalizedText) => string): MenuPage {
  switch (holds.by) {
    case 'pause':
      return page(id, MENU_WORDS.paused, [MENU_WORDS.theyPaused])
    case 'question':
      return page(id, undefined, [MENU_WORDS.oneMore, MENU_WORDS.goesOnSoon])
    case 'title':
      return page(id, undefined, [MENU_WORDS.theyChoose])
    case 'moment':
      return page(id, undefined, [MENU_WORDS.oneMoment])
    case 'over': {
      const { ending } = holds
      if (!ending) return page(id, MENU_WORDS.gameOver, [MENU_WORDS.theyDecide])
      return page(id, undefined, [...endingWords(say(ending.text)), MENU_WORDS.theyDecide])
    }
  }
}

function page(id: string, title: LocalizedText | undefined, words: readonly LocalizedText[]): MenuPage {
  const rows = words.map((label, i): MenuRow => ({ id: `text-${i}`, label, kind: 'text' }))
  // Leads nowhere, but a tap shows the next lines of a long page.
  return { id, title, rows, onward: rows[rows.length - 1].id, comesByItself: true, cursor: 0 }
}
