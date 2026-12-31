import { type Entity, type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { PlayerNewsComponent } from '../components/player-news.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { learnedIn } from '../services/hinted-players.ts'
import { playingHand } from '../services/keyboard-seen.ts'
import { looksOn } from '../services/looks-on.ts'
import { NewsClock } from '../services/news-clock.ts'
import { type PlayerNews, playerNewsWords } from '../services/play-along-menu.ts'
import { NEWS_LINE_MS } from '../services/player-busy.ts'
import { seatsOf } from '../services/seats.ts'
import { nameOfHero, numberOfHero } from '../services/whose-turn.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { playerNumbers } from '../utils/players.ts'
import { seatNews } from '../utils/seat-news.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot this system writes its line to. */
export const PLAYER_NEWS_SLOT = 'player-news'

/** A line that names several things takes longer to read. */
const THINGS_LINE_MS = 5000

/** The seats the players know of. Per engine: somebody may lose their gamepad while a door swaps the maps. */
const toldSeats = new WeakMap<object, readonly Seat[]>()

/**
 * Says in one line at the top who came, who went, whose gamepad or line is gone or back,
 * who sits out, and what somebody who stopped or is back hands over, once no text or menu is up. Whoever plays alone hears once in
 * a run that there is room for somebody more. Of the players it looks at the seats and the
 * heroes alone, so it says the same whoever changed them.
 */
export class PlayerNewsSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private readonly clock = new NewsClock()

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly items: readonly ItemDefinition[] = [],
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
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
    const resting = world.queryManager.createQuery([PlayerComponent, SitsOutComponent])
    const rests = (hero: Entity) => this.tell(scene, newsOfRest(scene, hero))
    // Whoever is back is there to be seen.
    const isBack = (hero: Entity) => this.forget(scene, newsOfRest(scene, hero))
    resting.entityAdded$.subscribe(rests)
    resting.entityRemoved$.subscribe(isBack)
    this.subscriptions.add(
      () => resting.entityAdded$.unsubscribe(rests),
      () => resting.entityRemoved$.unsubscribe(isBack),
      this.events.on(EngineEvent.THINGS_CHANGED_HANDS, (things) => {
        // Who came or went is said before what they have with them.
        if (!looksOn(scene)) this.lookAtSeats(scene)
        this.tell(scene, [{ what: 'things', ...things }])
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        this.clock.startOver()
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
    if (!looksOn(scene)) {
      this.lookAtSeats(scene)
      this.tellOfRoom(scene)
    }
    const told = SessionState.get(scene, PlayerNewsComponent)
    if (!told) return
    const { clock } = this
    const wasSeen = told.shownMs > 0
    const isRead = clock.pass(scene, told, elapsedMs)
    if (isRead || (wasSeen && clock.isBusy && this.isRoomFound(scene, told))) told.news.shift()
    const [news] = clock.isCalm ? told.news : []
    setHudSlot(
      scene,
      PLAYER_NEWS_SLOT,
      news ? { text: this.said(playerNewsWords(news, { items: this.items, languages: this.languages })) } : null,
    )
    // Also while no line is up: after a door this ends one that was there for long enough before it.
    if (clock.show(told, news ? elapsedMs : 0, told.news[0]?.what === 'things' ? THINGS_LINE_MS : NEWS_LINE_MS))
      told.news.shift()
    if (told.news.length === 0 && !news) SessionState.unset(scene, PlayerNewsComponent)
  }

  /** Whoever pauses has found the button that one is about. */
  private isRoomFound(scene: Scene, { news: [first] }: PlayerNewsComponent): boolean {
    return first?.what === 'room' && SessionState.get(scene, PausedComponent)?.byPlayer === true
  }

  private lookAtSeats(scene: Scene): void {
    const now = seatsOf(scene.engine)
    const news = seatNews(toldSeats.get(scene.engine) ?? now, now)
    toldSeats.set(scene.engine, now)
    this.tell(scene, news)
  }

  /** Not before they can walk: one hint after the other. Whoever has played with somebody needs none. */
  private tellOfRoom(scene: Scene): void {
    const learned = learnedIn(scene)
    if (learned.company) return
    const isAlone = seatsOf(scene.engine).length < 2
    if (isAlone && !learned.walked.has(this.localPlayerId)) return
    learned.company = true
    if (isAlone) this.tell(scene, [{ what: 'room', hand: playingHand(scene.engine) }])
  }

  private tell(scene: Scene, news: readonly PlayerNews[]): void {
    if (news.length === 0) return
    const told = SessionState.get(scene, PlayerNewsComponent)
    if (told) {
      // What happened to a player since says better how things stand.
      // And that there is room for somebody is no news once there is any.
      const isOld = (known: PlayerNews) =>
        known.what === 'room' || news.some(({ what, number }) => what !== 'things' && number === known.number)
      const left = told.news.filter((known) => !isOld(known))
      if (left[0] !== told.news[0]) told.shownMs = 0
      told.news = [...left, ...news]
    } else {
      this.clock.startOver()
      SessionState.set(scene, new PlayerNewsComponent([...news]))
    }
  }

  private forget(scene: Scene, [news]: readonly PlayerNews[]): void {
    const told = SessionState.get(scene, PlayerNewsComponent)
    if (!told || !news) return
    const left = told.news.filter(({ what, number }) => what !== news.what || number !== news.number)
    if (left[0] !== told.news[0]) told.shownMs = 0
    told.news = left
  }

  private said(words: ReturnType<typeof playerNewsWords>): string {
    return playedText(words, this.languages, this.locale)
  }
}

/** That `hero` sits out. Empty for one without a number: they play alone. */
function newsOfRest(scene: Scene, hero: Entity): PlayerNews[] {
  const number = numberOfHero(hero, playerNumbers(seatsOf(scene.engine)))
  if (number === undefined) return []
  const name = nameOfHero(scene, hero)
  return [{ what: 'rests', number, ...(name !== undefined && { name }) }]
}
