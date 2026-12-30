import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SaveNewsComponent } from '../components/save-news.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { saveNewsWords } from '../services/menu-words.ts'
import { NewsClock } from '../services/news-clock.ts'
import { playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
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
  private readonly clock = new NewsClock()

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
        this.clock.startOver()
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
    if (this.clock.pass(scene, told, elapsedMs)) told.news = null
    const news = this.clock.isCalm ? told.news : null
    setHudSlot(scene, SAVE_NEWS_SLOT, news && { text: playedText(saveNewsWords(news), this.languages, this.locale) })
    if (news && this.clock.show(told, elapsedMs)) told.news = null
  }

  private tell(news: NonNullable<SaveNewsComponent['news']>): void {
    const told = this.scene && SessionState.get(this.scene, SaveNewsComponent)
    if (told) Object.assign(told, { news, shownMs: 0 })
  }
}
