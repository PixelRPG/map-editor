import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { type Gain, GainNewsComponent } from '../components/gain-news.component.ts'
import { LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import type { HudSlotValue } from '../components/hud-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { goldGained, itemGained, nowInUse } from '../services/menu-words.ts'
import { isPlayerBusy, NEWS_CALM_MS, NEWS_LINE_MS, NEWS_READ_MS } from '../services/player-busy.ts'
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
 * It tells what really came into the bag, so a full one says nothing. More of
 * what still waits or is on the screen adds up in one line, and several things
 * come one after the other, once no text or menu is up.
 */
export class GainNewsSystem extends System {
  public readonly systemType = SystemType.Update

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
      this.events.on(EngineEvent.INVENTORY_CHANGED, ({ playerId, itemId, qty }) => {
        if (playerId === this.localPlayerId && qty > 0) this.add(itemId, qty)
      }),
      this.events.on(EngineEvent.GOLD_CHANGED, ({ playerId, amount }) => {
        if (playerId === this.localPlayerId && amount > 0) this.add(null, amount)
      }),
      // Heard before or after the thing itself, whichever system was first.
      this.events.on(EngineEvent.EQUIPMENT_CHANGED, ({ playerId, itemId, auto }) => {
        if (playerId === this.localPlayerId && itemId !== null && auto) this.add(itemId, 0, true)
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
    const [gain, next] = news.gains
    const isShown = gain !== undefined && this.calmMs >= NEWS_CALM_MS
    setHudSlot(scene, GAIN_SLOT, isShown ? this.lineOf(gain) : null)
    if (!isShown) return
    news.shownMs += elapsedMs
    if (news.shownMs < (next ? NEWS_READ_MS : NEWS_LINE_MS)) return
    news.gains.shift()
    news.shownMs = 0
  }

  private add(itemId: string | null, qty: number, isInUse = false): void {
    const news = this.scene && SessionState.get(this.scene, GainNewsComponent)
    if (!news) return
    const known = news.gains.find((gain) => gain.itemId === itemId)
    if (!known) {
      news.gains.push({ itemId, qty, isInUse })
      return
    }
    known.qty += qty
    known.isInUse ||= isInUse
    // It says something new now, which takes its time to read.
    if (known === news.gains[0]) news.shownMs = 0
  }

  private lineOf({ itemId, qty, isInUse }: Gain): HudSlotValue {
    const { default: fallback } = effectiveLanguages(this.languages)
    const locale = this.locale ?? fallback
    if (itemId === null) return { icon: 'coin', text: resolveText(goldGained(qty), locale, fallback) }
    const item = this.items.find(({ id }) => id === itemId)
    const name = resolveText(item?.name ?? itemId, locale, fallback)
    return { text: resolveText(isInUse ? nowInUse(name) : itemGained(name, qty), locale, fallback) }
  }
}
