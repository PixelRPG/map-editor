import { type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SaveCardsComponent } from '../components/save-cards.component.ts'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { BACK_ROW, LOAD_ROW, PAUSE_PAGE, QUIT_PAGE, SAVE_FIRST_ROW, SAVE_ROW } from '../services/menu-build.ts'
import {
  closeMenu,
  openMenu,
  popMenuPage,
  pushMenuPage,
  rebuildMenuPages,
  replaceMenuPage,
  topMenuPage,
} from '../services/menu-state.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { SavePlace } from '../services/save-load.ts'
import { runRefusal, SaveRefusal, whoHoldsUp } from '../services/save-refusal.ts'
import {
  ARRIVED_PAGE,
  arrivedPage,
  cardPage,
  LOAD_OVER_PAGE,
  LOAD_PAGE,
  loadChoiceOf,
  loadOverPage,
  loadPage,
  SAVE_DAMAGED_PAGE,
  SAVE_OVER_PAGE,
  SAVE_PAGE,
  type SaveCardFailure,
  type SaveChoice,
  saveChoiceOf,
  savePage,
} from '../services/save-menu.ts'
import type { MenuPage } from '../types/MenuPage.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import {
  namedSlots,
  type SaveHeader,
  type SaveHost,
  type SaveSlotId,
  type SaveSlotInfo,
} from '../services/save-store.ts'
import { effectiveLanguages, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The reasons that are only about a moment. */
const PASSING: ReadonlySet<SaveCardFailure> = new Set([
  SaveRefusal.Busy,
  SaveRefusal.Defeated,
  SaveRefusal.Elsewhere,
  SaveRefusal.Away,
])

/**
 * What the rows of the save pages do, what the cards show, and the word to the
 * player after a load that could not put the hero back.
 *
 * The slots are read as a run begins on a map, as the pause menu opens and after
 * every change, never per frame. Each reading is told of by `SAVE_SLOTS_READ`.
 *
 * The store answers when it likes. Every answer goes into
 * {@link SaveCardsComponent} first and reaches a page only if that is still
 * open; one that was overtaken by a later reading, or comes after the run, is
 * dropped. `SaveSystem` takes the saves.
 *
 * The question about a damaged save is answered here on every page that asks it
 * ({@link SaveOfferPage}).
 */
export class SaveMenuSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    /** Absent = this game cannot be saved. */
    private readonly host?: SaveHost,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  /**
   * Switch the language the times are written in, at once on every page that
   * is open; `undefined` = the project default.
   */
  public setLocale(locale: string | undefined): void {
    if (locale === this.locale) return
    this.locale = locale
    const cards = this.cards()
    if (this.scene && cards) rebuildMenuPages(this.scene, (page) => this.respoken(cards, page))
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        SessionState.set(scene, new SaveCardsComponent())
        if (mode) void this.read()
      }),
      this.events.on(EngineEvent.MENU_OPENED, ({ page }) => {
        if (page === PAUSE_PAGE) void this.read()
      }),
      this.events.on(EngineEvent.MENU_CLOSED, () => {
        const cards = this.cards()
        // What the player did not manage is told; the game's own failure stays until it saves again.
        for (const slotId of cards?.failures.keys() ?? []) if (slotId !== 'auto') cards?.failures.delete(slotId)
      }),
      this.events.on(EngineEvent.MENU_ROW_PICKED, ({ page, row }) => this.pick(page, row)),
      this.events.on(EngineEvent.SAVE_LOADED, ({ place }) => {
        if (place !== SavePlace.Saved && scene.engine.currentScene === scene) openMenu(scene, arrivedPage(place))
      }),
      this.events.on(EngineEvent.SAVE_WRITTEN, ({ slotId, header }) => this.written(slotId, header)),
      this.events.on(EngineEvent.SAVE_FAILED, ({ slotId, reason }) => this.settle(slotId, reason)),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  /** A paused run does not get here, so the card says the reason until the pause is over. */
  public onUpdate(): void {
    const cards = this.cards()
    if (cards && cards.failures.size > 0) this.forgetPassedRefusals(cards)
  }

  /** These are {@link PASSING}. Once the moment is over they would name a reason that is gone. */
  private forgetPassedRefusals(cards: SaveCardsComponent): void {
    const { scene } = this
    const refused = [...cards.failures].filter(([, reason]) => PASSING.has(reason))
    // Asking walks the entities, so only while there is something to forget.
    if (!scene || refused.length === 0) return
    const now = runRefusal(scene, this.localPlayerId)
    const passed = refused.filter(([, reason]) => reason !== now)
    if (passed.length === 0) return
    for (const [slotId] of passed) cards.failures.delete(slotId)
    this.events.emit(EngineEvent.SAVE_SLOTS_READ, {})
  }

  private cards(): SaveCardsComponent | null {
    return this.scene && SessionState.get(this.scene, SaveCardsComponent)
  }

  private spoken(): string {
    return this.locale ?? effectiveLanguages(this.languages).default
  }

  private savePage(scene: Scene, cards: SaveCardsComponent): MenuPage {
    const own = SessionState.get(scene, SaveSessionComponent)?.saves.slots
    const isForTestRun = this.host?.store()?.isForTestRun
    const { slots, unreadable, busy, failures } = cards
    return savePage(
      { slots, unreadable, busy, failures, who: whoHoldsUp(scene, this.localPlayerId), own, isForTestRun },
      this.spoken(),
    )
  }

  /** `page` with its times in the language of now; `null` where it has none. */
  private respoken(cards: SaveCardsComponent, page: MenuPage): MenuPage | null {
    if (page.id === SAVE_PAGE && this.scene) return this.savePage(this.scene, cards)
    if (page.id === LOAD_PAGE) return loadPage(cards, this.spoken())
    if (page.id === LOAD_OVER_PAGE && this.scene) {
      const asked = page.rows.map(({ id }) => loadChoiceOf(id)).find(Boolean)
      const slot = cards.slots?.find(({ slotId }) => slotId === asked)
      return slot?.kind === 'ok' ? this.loadOverPage(this.scene, slot) : null
    }
    if (page.id !== SAVE_OVER_PAGE && page.id !== SAVE_DAMAGED_PAGE) return null
    const choices = page.rows.flatMap(({ id }) => saveChoiceOf(id) ?? [])
    const slot = cards.slots?.find(({ slotId }) => slotId === choices[0]?.slotId)
    const canWrite = choices.some(({ kind }) => kind === 'write')
    const next = slot ? cardPage(slot, this.spoken(), canWrite) : null
    // The slot may hold something else by now; the question stays the one that was asked.
    return next?.id === page.id ? next : null
  }

  private pick(page: string, row: string): void {
    const { scene } = this
    const cards = this.cards()
    const menu = scene && SessionState.get(scene, MenuStateComponent)
    if (!scene || !cards || !menu) return
    if (page === ARRIVED_PAGE) closeMenu(scene)
    if (page === PAUSE_PAGE && row === SAVE_ROW) pushMenuPage(scene, this.savePage(scene, cards))
    if (page === PAUSE_PAGE && row === LOAD_ROW) pushMenuPage(scene, loadPage(cards, this.spoken()))
    if (page === LOAD_PAGE) this.pickLoad(scene, row)
    if (page === LOAD_OVER_PAGE) {
      const slotId = loadChoiceOf(row)
      if (slotId) this.load(scene, slotId)
      else if (row === BACK_ROW) popMenuPage(scene)
    }
    if (page === QUIT_PAGE && row === SAVE_FIRST_ROW) {
      // Back in the question the harmless answer is the one a confirm picks.
      const question = topMenuPage(menu)
      question.cursor = question.rows.length - 1
      pushMenuPage(scene, this.savePage(scene, cards))
    }
    if (page !== SAVE_PAGE && page !== SAVE_OVER_PAGE && page !== SAVE_DAMAGED_PAGE) return
    const choice = saveChoiceOf(row)
    if (row === BACK_ROW) popMenuPage(scene)
    else if (page === SAVE_PAGE) this.pickCard(scene, cards, row)
    else if (choice) {
      popMenuPage(scene)
      this.carryOut(cards, choice)
    }
  }

  private pickLoad(scene: Scene, row: string): void {
    if (row === BACK_ROW) popMenuPage(scene)
    const slot = this.cards()?.slots?.find(({ slotId, kind }) => slotId === row && kind === 'ok')
    if (slot?.kind !== 'ok') return
    // A test run has nothing to lose.
    if (this.host?.store()?.isForTestRun) this.load(scene, slot.slotId)
    else pushMenuPage(scene, this.loadOverPage(scene, slot))
  }

  private loadOverPage(scene: Scene, slot: SaveSlotInfo & { kind: 'ok' }): MenuPage {
    const last = SessionState.get(scene, SaveSessionComponent)?.saves.lastSavedAt
    return loadOverPage(slot, last === undefined ? null : Date.now() - last, this.spoken())
  }

  private load(scene: Scene, slotId: SaveSlotId): void {
    closeMenu(scene)
    this.events.emit(EngineEvent.LOAD_REQUESTED, { slotId })
  }

  private pickCard(scene: Scene, cards: SaveCardsComponent, row: string): void {
    const slot = cards.slots?.find(({ slotId }) => slotId === row)
    if (!slot) return
    const next = cardPage(slot, this.spoken())
    if (next) pushMenuPage(scene, next)
    else this.carryOut(cards, { kind: 'write', slotId: slot.slotId })
  }

  private carryOut(cards: SaveCardsComponent, choice: SaveChoice): void {
    const { slotId } = choice
    cards.busy.add(slotId)
    cards.failures.delete(slotId)
    this.show()
    if (choice.kind === 'older') void this.restoreOlder(slotId)
    else this.events.emit(EngineEvent.SAVE_REQUESTED, { slotId, ...(choice.replace && { replace: choice.replace }) })
  }

  private async restoreOlder(slotId: SaveSlotId): Promise<void> {
    let restored = false
    try {
      restored = (await this.host?.store()?.restoreOlder(slotId)) ?? false
    } catch (error) {
      this.logger.error(`[SaveMenuSystem] the older copy of slot ${slotId} could not be put back:`, error)
    }
    this.settle(slotId, restored ? null : 'older')
  }

  /**
   * The game saves by itself while somebody walks, and reading all slots again
   * would be seen on a slow device. What is in this one is known.
   */
  private written(slotId: SaveSlotId, header: SaveHeader): void {
    const cards = this.cards()
    if (slotId !== 'auto' || !cards?.slots || !this.host) {
      this.settle(slotId, null)
      return
    }
    const [slot] = namedSlots([{ slotId, kind: 'ok', header }], this.host)
    cards.slots = cards.slots.map((known) => (known.slotId === slotId ? slot : known))
    cards.busy.delete(slotId)
    cards.failures.delete(slotId)
    this.show()
    this.events.emit(EngineEvent.SAVE_SLOTS_READ, {})
  }

  /** Something was done to a slot. Its card says how that went once the slots are read again. */
  private settle(slotId: SaveSlotId, failure: SaveCardFailure | null): void {
    const cards = this.cards()
    if (!cards) return
    cards.busy.delete(slotId)
    if (failure) cards.failures.set(slotId, failure)
    else cards.failures.delete(slotId)
    if (this.scene && isRuntimeModeActive(this.scene)) void this.read()
  }

  private async read(): Promise<void> {
    const { scene, host } = this
    const cards = this.cards()
    const store = host?.isGuest() ? null : host?.store()
    if (!scene || !cards) return
    if (!store || !host) return this.show()
    const reading = ++cards.reading
    let slots: SaveCardsComponent['slots'] = null
    try {
      slots = namedSlots(await store.list(), host)
    } catch (error) {
      this.logger.error('[SaveMenuSystem] the saves could not be read:', error)
    }
    if (this.scene !== scene || this.cards() !== cards || cards.reading !== reading) return
    cards.slots = slots
    cards.unreadable = slots === null
    this.show()
    this.events.emit(EngineEvent.SAVE_SLOTS_READ, {})
  }

  /** Draw the pages of saves anew where they are open, also below a question. The cursor stays. */
  private show(): void {
    const cards = this.cards()
    if (!this.scene || !cards) return
    replaceMenuPage(this.scene, this.savePage(this.scene, cards))
    replaceMenuPage(this.scene, loadPage(cards, this.spoken()))
  }
}
