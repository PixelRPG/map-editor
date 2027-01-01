import { type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { DroppedThingComponent, ItemComponent, PlacementIdComponent } from '../components/index.ts'
import { isDeclaredItem } from '../services/declared-item.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Consumes `trigger-fired` events on entities with an
 * {@link ItemComponent} — emits a `item-picked-up` event with the
 * resolved \`itemId\`/\`qty\`, plays the optional pickup sound via
 * the audio bus, and removes the entity from the scene.
 *
 * A taken pickup stays taken: the system emits `thing-removed` for the
 * placement it consumed, `PresenceSystem` records it in
 * `world.removedThings`, and a run does not build it again. The editor
 * does, when the run is over: `MapScene.rebuildThings`. `TriggerSpec.once` still keeps the trigger from re-firing
 * within the scene.
 *
 * Engine stays inventory-agnostic: the `item-picked-up` event
 * carries the bag of pickup data and project code decides what
 * "inventory" means.
 *
 * Stateless system — the world + scene references stay captured in
 * the `TRIGGER_FIRED` subscription closure installed at `onInitialize`,
 * never on the system instance.
 */
export class ItemPickupSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly items: readonly ItemDefinition[] = [],
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)

    this.subscriptions.add(
      this.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId, playerId }) => {
        const entity = world.entityManager.getById(entityId)
        // Removal is deferred to the next update; a second fire in the same frame must not grant again.
        if (!entity?.isActive) return
        const item = entity.get(ItemComponent)
        if (!item) return

        this.grant(item, playerId)
        // What was in a thing that broke is no more in it from now on.
        const placementId = entity.get(DroppedThingComponent)?.thing.from ?? entity.get(PlacementIdComponent)?.id
        if (placementId) this.events.emit(EngineEvent.THING_REMOVED, { placementId })
        entity.kill()
        scene.world.entityManager.removeEntity(entity)
      }),
    )
  }

  /** What the taken thing hands over. With no item of the project it is only gone, sound and all. */
  private grant({ itemId, qty, pickupSound }: ItemComponent, playerId: string | undefined): void {
    if (!isDeclaredItem(this.items, itemId)) {
      this.events.emit(EngineEvent.ITEM_MISSING, { itemId })
      if (pickupSound) this.events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: pickupSound })
      return
    }
    this.events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, pickupSound, playerId })
    this.logger.info(`[ItemPickupSystem] picked up ${qty}× ${itemId}`)
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    // Reactive — work happens in the event subscription.
  }
}
