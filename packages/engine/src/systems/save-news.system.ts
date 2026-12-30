import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SaveNewsComponent } from '../components/save-news.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { saveNewsWords } from '../services/menu-words.ts'
import { isPlayerBusy, NEWS_CALM_MS, NEWS_LINE_MS, NEWS_READ_MS } from '../services/player-busy.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot this system writes its line to. */
export const SAVE_NEWS_SLOT = 'save-news'

/**
 * Says in one line at the top how a save went that a step asked for
 * (`save-game`), once no text or menu is up. Only the last one counts: a later
 * one says better how things stand.
 *
 * What the game saves by itself stays silent, or every door would say it. The
 * page of the saves answers on the card.
 */
export class SaveNewsSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private calmMs = 0

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
  ) {
    super()
  }

  /** Switch the language of the line; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        this.calmMs = 0
        setHudSlot(scene, SAVE_NEWS_SLOT, null)
        if (mode) SessionState.set(scene, new SaveNewsComponent())
        else SessionState.unset(scene, SaveNewsComponent)
      }),
      this.events.on(EngineEvent.SAVE_WRITTEN, ({ byStep }) => {
        if (byStep) this.tell('saved')
      }),
      this.events.on(EngineEvent.SAVE_FAILED, ({ byStep, reason }) => {
        if (byStep) this.tell(reason)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, SAVE_NEWS_SLOT, null)
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    const told = scene && SessionState.get(scene, SaveNewsComponent)
    if (!scene || !told) return
    const isBusy = isPlayerBusy(scene)
    this.calmMs = isBusy ? 0 : this.calmMs + elapsedMs
    if (isBusy) {
      if (told.shownMs >= NEWS_READ_MS) told.news = null
      told.shownMs = 0
    }
    const isShown = told.news !== null && this.calmMs >= NEWS_CALM_MS
    setHudSlot(scene, SAVE_NEWS_SLOT, isShown && told.news ? { text: this.wordsOf(told.news) } : null)
    if (!isShown) return
    told.shownMs += elapsedMs
    if (told.shownMs >= NEWS_LINE_MS) told.news = null
  }

  private tell(news: NonNullable<SaveNewsComponent['news']>): void {
    const told = this.scene && SessionState.get(this.scene, SaveNewsComponent)
    if (told) Object.assign(told, { news, shownMs: 0 })
  }

  private wordsOf(news: NonNullable<SaveNewsComponent['news']>): string {
    const { default: fallback } = effectiveLanguages(this.languages)
    return resolveText(saveNewsWords(news), this.locale ?? fallback, fallback)
  }
}
