import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GainNewsComponent } from '../components/gain-news.component.ts'
import { type GameEnding, GameOverStateComponent } from '../components/game-over-state.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import {
  creditsPageId,
  creditsPages,
  ENDING_PAGE,
  endingPage,
  LAST_GAINS_PAGE,
  lastGainsPage,
  LEAVE_ROW,
  NEXT_ROW,
} from '../services/credits-pages.ts'
import { gainWords } from '../services/gain-words.ts'
import { openMenu, popMenuPage, pushMenuPage, topMenuPage, turnMenuPage } from '../services/menu-state.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { canLeaveRun, leaveRun, RunHome, runHome } from '../services/run-home.ts'
import { holdEndedRun, RUN_OVER_QUIET_MS } from '../services/run-over.ts'
import { NEWS_READ_MS } from '../services/player-busy.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { drawTitleBackdrop, eraseTitleBackdrop, type TitleBackdrop } from '../services/title-backdrop.ts'
import { CREDITS_ROW, TITLE_PAGE } from '../services/title-menu.ts'
import type { CreditEntry } from '../types/data/CreditEntry.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { type LocalizedText, playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap, type MenuPage } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

const BLACK = '#000000'

/**
 * The end of a story, and who made it. On `ENDING_REACHED` the picture goes
 * black and what is open closes; after a moment the pages begin (first what the
 * hero got just before, if nobody could read it yet), and the last
 * one leads out of the run. The title page opens the same credits.
 *
 * Nothing here writes a save. Out of the run is where quitting leads, or a new
 * game where that would be nowhere.
 */
export class EndingSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private ending: GameEnding | null = null
  private backdrop: TitleBackdrop | null = null
  /** The player is on the way out; a second press would begin twice. */
  private isLeaving = false

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    /** What the project is called. */
    private readonly name: LocalizedText = '',
    private readonly credits: readonly CreditEntry[] = [],
    private readonly items: readonly ItemDefinition[] = [],
    private readonly languages?: ProjectLanguages,
    private locale?: string,
  ) {
    super()
  }

  /** Another language from the next ending on; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.ENDING_REACHED, ({ text }) => {
        if (!isRuntimeModeActive(scene) || SessionState.get(scene, GameOverStateComponent)) return
        SessionState.set(scene, new GameOverStateComponent({ text }))
      }),
      SessionState.subscribe(scene, GameOverStateComponent, (over) => {
        const ending = over?.ending ?? null
        if (ending === this.ending) return
        this.close()
        if (ending) this.begin(scene, ending)
      }),
      this.events.on(EngineEvent.MENU_ROW_PICKED, ({ page, row }) => this.pick(scene, page, row)),
      // The way out could not be taken, so it has to be open again.
      this.events.on(EngineEvent.ERROR, () => {
        this.isLeaving = false
      }),
    )
  }

  public dispose(): void {
    this.close()
    this.subscriptions.closeAll()
    this.scene = null
  }

  /** Keeps the black as large as the surface. */
  public onUpdate(): void {
    if (this.scene && this.ending) this.backdrop = drawTitleBackdrop(this.scene, null, this.backdrop, BLACK)
  }

  private begin(scene: Scene, ending: GameEnding): void {
    this.ending = ending
    holdEndedRun(scene)
    this.onUpdate()
    setTimeout(() => {
      if (this.scene !== scene || this.ending !== ending) return
      const gains = this.untold(scene)
      openMenu(scene, gains.length > 0 ? lastGainsPage(gains, this.name) : this.words(scene, ending))
    }, RUN_OVER_QUIET_MS)
  }

  private words(scene: Scene, { text }: GameEnding): MenuPage {
    return endingPage(
      playedText(text, this.languages, this.locale),
      this.name,
      this.credits.length > 0,
      this.wayOut(scene),
    )
  }

  /** What the hero got and no line has told: a chest that ends the game is empty before anybody knows what was in it. */
  private untold(scene: Scene): LocalizedText[] {
    const news = SessionState.get(scene, GainNewsComponent)
    if (!news) return []
    const isFirstRead = news.shownMs >= NEWS_READ_MS
    const untold = news.gains.slice(isFirstRead ? 1 : 0).filter(({ ways }) => !ways)
    return untold.map((gain) => gainWords(gain, this.items, this.languages))
  }

  private close(): void {
    if (this.backdrop) eraseTitleBackdrop(this.backdrop)
    this.backdrop = null
    this.ending = null
    this.isLeaving = false
  }

  private pick(scene: Scene, page: string, row: string): void {
    const menu = SessionState.get(scene, MenuStateComponent)
    // While a door swaps the maps, both of them hear this.
    if (!menu || topMenuPage(menu).id !== page) return
    if (page === TITLE_PAGE && row === CREDITS_ROW) {
      const [first] = this.pages(scene)
      if (first) pushMenuPage(scene, first)
      return
    }
    if (page === LAST_GAINS_PAGE) {
      if (row === NEXT_ROW && this.ending) turnMenuPage(scene, this.words(scene, this.ending))
      return
    }
    const pages = this.pages(scene)
    const at = page === ENDING_PAGE ? -1 : pages.findIndex((_, i) => creditsPageId(i) === page)
    if (at < 0 && page !== ENDING_PAGE) return
    if (row === NEXT_ROW && pages[at + 1]) turnMenuPage(scene, pages[at + 1])
    else if (row === LEAVE_ROW) this.leave(scene)
  }

  private pages(scene: Scene): MenuPage[] {
    return creditsPages(this.credits, this.ending ? this.wayOut(scene) : MENU_WORDS.back)
  }

  /** What the way out of the run is called, by where it leads. */
  private wayOut(scene: Scene): LocalizedText {
    if (!canLeaveRun(scene)) return MENU_WORDS.newGame
    return runHome(scene.engine) === RunHome.Title ? MENU_WORDS.toTitle : MENU_WORDS.done
  }

  private leave(scene: Scene): void {
    if (!this.ending) {
      popMenuPage(scene)
      return
    }
    if (this.isLeaving) return
    this.isLeaving = true
    if (canLeaveRun(scene)) leaveRun(scene, this.events)
    else this.events.emit(EngineEvent.NEW_GAME_REQUESTED, { here: runHome(scene.engine) === RunHome.Map })
  }
}
