import { type EventEmitter, Logger, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { InnComponent } from '../components/inn.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { ShopComponent } from '../components/shop.component.ts'
import { isHeroOf } from '../services/heroes.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { looksOn } from '../services/looks-on.ts'
import { innMenu, resolveStock, sellOffers, shopMenu } from '../services/shop-menu.ts'
import { heroesPlayedHere, whoseEyes } from '../services/whose-eyes.ts'
import { heroesByNumber } from '../services/whose-turn.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot this system writes the local player's purse to. */
export const GOLD_SLOT = 'gold'

/**
 * Shops and inns. Event-driven, nothing per frame: when the action button
 * fires at a thing carrying `shop` or `inn`, the list is GENERATED from the
 * pressing player's purse and bag (`shop-menu.ts`) and handed to the
 * sequencer as a run, so a purchase is an ordinary `give-item` +
 * `change-gold` and `InventorySystem` stays the only writer of bag and
 * purse. The buyer is the player whose trigger it was; with several peers
 * the host validates exactly as it does for any other `InventorySystem` write.
 *
 * It also shows the local player's purse in the `gold` HUD slot. Where several play
 * in one picture it is there during a sale only, and is the buyer's. The save
 * record is where every change of it arrives, a new game and a door included.
 */
export class EconomySystem extends System {
  public readonly systemType = SystemType.Update
  /** Shows the gold; shops and inns open only where the run is led. */
  public readonly kind = 'shows'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private readonly warned = new Set<string>()
  private scene: Scene | null = null
  private runs: Query<typeof ActionRunComponent> | null = null
  private heroes: Query<typeof PlayerComponent> | null = null
  private shops: Query<typeof ShopComponent> | null = null
  /** Which version of the record the purse was read from. */
  private purseRevision: number | undefined

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly items: readonly ItemDefinition[] = [],
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    this.runs.entityRemoved$.subscribe(this.onRunEnded)
    this.heroes = world.queryManager.createQuery([PlayerComponent])
    this.heroes.entityAdded$.subscribe(this.onHeroesChanged)
    this.heroes.entityRemoved$.subscribe(this.onHeroesChanged)
    this.shops = world.queryManager.createQuery([ShopComponent])
    this.shops.entityAdded$.subscribe(this.onShopAdded)
    for (const entity of this.shops.entities) this.warnSkipped(entity.get(ShopComponent))

    this.subscriptions.add(
      SessionState.subscribe(scene, GameSaveStateComponent, () => this.showPurse(scene)),
      this.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId, by, playerId }) => {
        if (by !== 'action-button' || looksOn(scene)) return
        const entity = world.entityManager.getById(entityId)
        const shop = entity?.get(ShopComponent)
        const inn = entity?.get(InnComponent)
        if (!entity || (!shop && !inn)) return
        if (entity.has(ActionRunComponent) || this.blockingRunActive()) return
        const buyer = playerId ?? this.localPlayerId
        const mine = SessionState.get(scene, GameSaveStateComponent)?.record.players[buyer]
        const gold = mine?.gold ?? 0
        const actions: ActionData[] = shop
          ? shopMenu({
              offers: resolveStock(shop.stock, this.items).offers,
              sells: sellOffers(this.items, mine?.bag ?? {}, mine?.equipped ?? {}),
              bag: mine?.bag ?? {},
              gold,
              line: shop.line,
            })
          : innMenu({ price: inn?.price ?? 0, line: inn?.line, gold })
        // The sequencer advances it on its next tick and takes the controls while it waits.
        entity.addComponent(new ActionRunComponent([{ actions, cursor: 0 }], true, 'action-button', buyer))
        this.showPurse(scene, buyer)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, GOLD_SLOT, null)
    this.scene = null
    this.shops?.entityAdded$.unsubscribe(this.onShopAdded)
    this.shops = null
    this.heroes?.entityAdded$.unsubscribe(this.onHeroesChanged)
    this.heroes?.entityRemoved$.unsubscribe(this.onHeroesChanged)
    this.heroes = null
    this.runs?.entityRemoved$.unsubscribe(this.onRunEnded)
    this.runs = null
  }

  public onUpdate(_elapsed: number): void {
    // Somebody on another map may have spent some of it.
    const revision = this.scene && SessionState.get(this.scene, GameSaveStateComponent)?.revision
    if (this.scene && revision !== this.purseRevision) this.showPurse(this.scene)
  }

  private showPurse(scene: Scene, buyer = this.buyer()): void {
    this.purseRevision = SessionState.get(scene, GameSaveStateComponent)?.revision
    // One purse in a picture several share would look like everybody's.
    if (buyer === undefined && heroesPlayedHere(scene).length > 1) {
      setHudSlot(scene, GOLD_SLOT, null)
      return
    }
    const players = SessionState.get(scene, GameSaveStateComponent)?.record.players
    const count = players?.[buyer ?? whoseEyes(scene, this.localPlayerId) ?? '']?.gold ?? 0
    const player = buyer === undefined ? undefined : this.numberOf(scene, buyer)
    setHudSlot(scene, GOLD_SLOT, player === undefined ? count : { count, player })
  }

  /** What `playerId` goes by while several play. */
  private numberOf(scene: Scene, playerId: string): number | undefined {
    const heroes = heroesByNumber(scene)
    return heroes.length < 2 ? undefined : heroes.find(({ hero }) => isHeroOf(hero, playerId))?.number
  }

  /** Who is at a shop or an inn just now. */
  private buyer(): string | undefined {
    const sale = this.runs?.entities.find((entity) => entity.has(ShopComponent) || entity.has(InnComponent))
    return sale?.get(ActionRunComponent)?.playerId
  }

  private readonly onHeroesChanged = (): void => {
    if (this.scene) this.showPurse(this.scene)
  }

  private readonly onRunEnded = (): void => {
    if (this.scene) this.showPurse(this.scene)
  }

  private readonly onShopAdded = (entity: { get(c: typeof ShopComponent): ShopComponent | undefined }): void =>
    this.warnSkipped(entity.get(ShopComponent))

  private warnSkipped(shop: ShopComponent | undefined): void {
    if (!shop) return
    for (const id of resolveStock(shop.stock, this.items).skipped) {
      if (this.warned.has(id)) continue
      this.warned.add(id)
      this.logger.warn(`[EconomySystem] "${id}" is not for sale: it is not a declared item or has no price; skipped`)
    }
  }

  private blockingRunActive(): boolean {
    for (const entity of this.runs?.entities ?? []) if (entity.get(ActionRunComponent)?.blocking) return true
    return false
  }
}
