import { type Scene, System, SystemType, type World } from 'excalibur'
import { PlayerNewsComponent } from '../components/player-news.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { looksOn } from '../services/looks-on.ts'
import { playerNewsWords } from '../services/play-along-menu.ts'
import { isPlayerBusy, NEWS_CALM_MS, NEWS_LINE_MS, NEWS_READ_MS } from '../services/player-busy.ts'
import { seatsOf } from '../services/seats.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { seatNews } from '../utils/seat-news.ts'
import type { Seat } from '../utils/seats.ts'
import { seatsOnMap } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot this system writes its line to. */
export const PLAYER_NEWS_SLOT = 'player-news'

/** The seats the players know of. Per engine: somebody may lose their gamepad while a door swaps the maps. */
const toldSeats = new WeakMap<object, readonly Seat[]>()

/**
 * Says in one line at the top who came, who went, and whose gamepad is gone or
 * back, once no text or menu is up. It looks at the seats alone, so it
 * says the same whoever changed them.
 */
export class PlayerNewsSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private calmMs = 0

  constructor(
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
        setHudSlot(scene, PLAYER_NEWS_SLOT, null)
        if (mode) return
        toldSeats.delete(scene.engine)
        SessionState.unset(scene, PlayerNewsComponent)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, PLAYER_NEWS_SLOT, null)
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    if (!scene || !SessionState.get(scene, RuntimeModeComponent)) return
    // The seats of this device say nothing about a run that another one leads.
    if (looksOn(scene)) return
    this.lookAtSeats(scene)
    const told = SessionState.get(scene, PlayerNewsComponent)
    if (!told) return
    const isBusy = isPlayerBusy(scene)
    this.calmMs = isBusy ? 0 : this.calmMs + elapsedMs
    if (isBusy && told.shownMs > 0) {
      if (told.shownMs >= NEWS_READ_MS) told.news.shift()
      told.shownMs = 0
    }
    const [news] = this.calmMs >= NEWS_CALM_MS ? told.news : []
    setHudSlot(scene, PLAYER_NEWS_SLOT, news ? { text: this.said(playerNewsWords(news)) } : null)
    if (news) told.shownMs += elapsedMs
    if (told.shownMs >= NEWS_LINE_MS) {
      told.news.shift()
      told.shownMs = 0
    }
    if (told.news.length === 0 && !news) SessionState.unset(scene, PlayerNewsComponent)
  }

  private lookAtSeats(scene: Scene): void {
    const now = seatsOnMap(seatsOf(scene.engine))
    const news = seatNews(toldSeats.get(scene.engine) ?? now, now)
    toldSeats.set(scene.engine, now)
    if (news.length === 0) return
    const told = SessionState.get(scene, PlayerNewsComponent)
    if (told) {
      // What happened to a player since says better how things stand.
      const left = told.news.filter(({ number }) => !news.some((one) => one.number === number))
      if (left[0] !== told.news[0]) told.shownMs = 0
      told.news = [...left, ...news]
    } else {
      this.calmMs = 0
      SessionState.set(scene, new PlayerNewsComponent(news))
    }
  }

  private said(words: ReturnType<typeof playerNewsWords>): string {
    const { default: fallback } = effectiveLanguages(this.languages)
    return resolveText(words, this.locale ?? fallback, fallback)
  }
}
