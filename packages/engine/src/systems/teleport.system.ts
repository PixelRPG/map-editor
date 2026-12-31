import { type Entity, type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { ActionRunComponent, TeleportComponent } from '../components/index.ts'
import { whoGoes } from '../services/door-taken.ts'
import { whenRunIsOver } from '../services/run-over.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Reacts to `trigger-fired` events whose firing entity carries a
 * {@link TeleportComponent} by emitting an engine-level "switch to
 * target map" intent.
 *
 * **Why not call `engine.loadMap` directly?**
 * The system has no reference to the engine. We emit a
 * `MAP_LOADED`-shaped event with the destination payload and let
 * the engine itself (the only owner of scene-switching) react. That
 * keeps systems decoupled from the engine class and keeps the
 * "scene switch" decision atomic from the engine's perspective —
 * a single ingress point for save-state, transition animation, etc.
 *
 * The host engine should listen for the dedicated
 * `'teleport-requested'` event the system emits and call
 * `Engine.loadMap(targetMapId)` + reposition the player at the
 * target tile. Until that wiring lands in the host, the system
 * logs the requested teleport for visibility.
 *
 * A thing that also carries a list travels after it: the map would
 * otherwise change under a text the list is showing. Hence registered
 * after `EventActionSystem`, whose run is there to be seen by then. A list
 * that ends at a `stop` keeps the hero here, which is how a door is locked.
 *
 * A thing that names no map yet goes nowhere: `target-missing` tells the maker, a player hears nothing.
 */
export class TeleportSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  /** The thing whose list has to end before it takes the hero along. */
  private waiting: { readonly entity: Entity; readonly playerId?: string } | null = null
  /** The thing whose list was over within its trigger, at a `stop`. */
  private haltedId: number | null = null

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)

    this.subscriptions.add(
      this.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId, playerId }) => {
        const isHalted = this.haltedId === entityId
        this.haltedId = null
        const entity = world.entityManager.getById(entityId)
        if (!entity || isHalted) return
        const teleport = entity.get(TeleportComponent)
        if (!teleport) return
        if (!teleport.targetMapId) {
          this.events.emit(EngineEvent.TARGET_MISSING, {})
          return
        }
        if (entity.has(ActionRunComponent)) this.waiting = { entity, playerId }
        else this.request(entity, playerId)
      }),
      this.events.on(EngineEvent.LIST_HALTED, ({ entityId }) => {
        this.haltedId = entityId
        if (this.waiting?.entity.id === entityId) this.forget()
      }),
      // Another way out was taken first, or nobody plays any more.
      this.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => {
        const goes = whoGoes(scene, door)
        if (!goes || goes.includes(this.waiting?.playerId ?? '')) this.forget()
      }),
      whenRunIsOver(scene, () => this.forget()),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.forget()
  }

  public onUpdate(_elapsed: number): void {
    this.haltedId = null
    const waiting = this.waiting
    if (!waiting || waiting.entity.has(ActionRunComponent)) return
    this.forget()
    if (waiting.entity.isActive) this.request(waiting.entity, waiting.playerId)
  }

  private forget(): void {
    this.waiting = null
  }

  private request(entity: Entity, playerId?: string): void {
    const teleport = entity.get(TeleportComponent)
    if (!teleport) return
    const { targetMapId, targetTileX, targetTileY, facing } = teleport
    this.events.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId, targetTileX, targetTileY, facing, playerId })
    this.logger.info(`[TeleportSystem] teleport requested → ${targetMapId} (${targetTileX}, ${targetTileY})`)
  }
}
