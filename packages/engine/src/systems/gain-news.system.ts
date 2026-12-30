import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { type Gain, GainNewsComponent } from '../components/gain-news.component.ts'
import { LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import type { HudSlotValue } from '../components/hud-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { gainWords } from '../services/gain-words.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { isInPlayView } from '../services/play-camera.ts'
import { isPlayerBusy, NEWS_CALM_MS, NEWS_LINE_MS, NEWS_READ_MS } from '../services/player-busy.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot this system writes its line to. */
export const GAIN_SLOT = 'gains'

/**
 * Says in one line at the top what the player got: a thing, gold, or gear that
 * went straight into use.
 *
 * It also says when a gate opened that is not in the picture: the player hears
 * of it once the scene is over, and not if they have seen it by then.
 *
 * It tells what really came into the bag, so a full one says nothing. More of
 * what still waits or is on the screen adds up in one line, and several things
 * come one after the other, once no text or menu is up. What another player
 * hands over is told by `PlayerNewsSystem`, in one line with who gave it.
 */
export class GainNewsSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private calmMs = 0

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
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        this.calmMs = 0
        setHudSlot(scene, GAIN_SLOT, null)
        if (mode) SessionState.set(scene, new GainNewsComponent())
        else SessionState.unset(scene, GainNewsComponent)
      }),
      this.events.on(EngineEvent.INVENTORY_CHANGED, ({ playerId, itemId, qty, handed }) => {
        if (!handed && playerId === whoseEyes(scene, this.localPlayerId) && qty > 0) this.add(itemId, qty)
      }),
      this.events.on(EngineEvent.GOLD_CHANGED, ({ playerId, amount, handed }) => {
        if (!handed && playerId === whoseEyes(scene, this.localPlayerId) && amount > 0) this.add(null, amount)
      }),
      this.events.on(EngineEvent.WAY_OPENED, (at) => this.addWay(at)),
      // Heard before or after the thing itself, whichever system was first.
      this.events.on(EngineEvent.EQUIPMENT_CHANGED, ({ playerId, itemId, auto }) => {
        if (playerId === whoseEyes(scene, this.localPlayerId) && itemId !== null && auto) this.add(itemId, 0, true)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, GAIN_SLOT, null)
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    const news = scene && SessionState.get(scene, GainNewsComponent)
    if (!scene || !news) return
    const isBusy = isPlayerBusy(scene)
    this.calmMs = isBusy ? 0 : this.calmMs + elapsedMs
    if (isBusy && news.shownMs > 0) {
      if (news.shownMs >= NEWS_READ_MS) news.gains.shift()
      news.shownMs = 0
    }
    this.forgetSeenWays(scene, news)
    const [gain, next] = news.gains
    const isShown = gain !== undefined && this.calmMs >= NEWS_CALM_MS
    setHudSlot(scene, GAIN_SLOT, isShown ? this.lineOf(gain) : null)
    if (!isShown) return
    news.shownMs += elapsedMs
    if (news.shownMs < (next ? NEWS_READ_MS : NEWS_LINE_MS)) return
    news.gains.shift()
    news.shownMs = 0
  }

  private addWay(at: { readonly x: number; readonly y: number }): void {
    const news = this.scene && SessionState.get(this.scene, GainNewsComponent)
    const known = news?.gains.find(({ ways }) => ways)
    if (known) known.ways?.push(at)
    else news?.gains.push({ itemId: null, qty: 0, isInUse: false, ways: [at] })
  }

  /** Whoever saw one of the gates needs no word of it; a line that is being read stays. */
  private forgetSeenWays(scene: Scene, { gains, shownMs }: GainNewsComponent): void {
    const at = gains.findIndex(({ ways }) => ways?.some((way) => isInPlayView(scene, way)))
    if (at > 0 || (at === 0 && shownMs === 0)) gains.splice(at, 1)
  }

  private add(itemId: string | null, qty: number, isInUse = false): void {
    const news = this.scene && SessionState.get(this.scene, GainNewsComponent)
    if (!news) return
    const known = news.gains.find((gain) => gain.itemId === itemId && !gain.ways)
    if (!known) {
      news.gains.push({ itemId, qty, isInUse })
      return
    }
    known.qty += qty
    known.isInUse ||= isInUse
    // It says something new now, which takes its time to read.
    if (known === news.gains[0]) news.shownMs = 0
  }

  private lineOf(gain: Gain): HudSlotValue {
    const { default: fallback } = effectiveLanguages(this.languages)
    const text = resolveText(gainWords(gain, this.items, this.languages), this.locale ?? fallback, fallback)
    return gain.itemId === null && !gain.ways ? { icon: 'coin', text } : { text }
  }
}
