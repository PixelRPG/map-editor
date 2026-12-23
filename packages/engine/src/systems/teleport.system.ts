import { type Entity, type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { ActionRunComponent, TeleportComponent } from '../components/index.ts'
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
 * after `EventActionSystem`, whose run is there to be seen by then.
 *
 * A thing that names no map yet goes nowhere, without an error.
 */
export class TeleportSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  /** The thing whose list has to end before it takes the hero along. */
  private waiting: Entity | null = null

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)

    this.subscriptions.add(
      this.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId }) => {
        const entity = world.entityManager.getById(entityId)
        if (!entity) return
        if (!entity.get(TeleportComponent)?.targetMapId) return
        if (entity.has(ActionRunComponent)) this.waiting = entity
        else this.request(entity)
      }),
      // Another way out was taken first, or nobody plays any more.
      this.events.on(EngineEvent.TELEPORT_REQUESTED, () => this.forget()),
      whenRunIsOver(scene, () => this.forget()),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.forget()
  }

  public onUpdate(_elapsed: number): void {
    const waiting = this.waiting
    if (!waiting || waiting.has(ActionRunComponent)) return
    this.forget()
    if (waiting.isActive) this.request(waiting)
  }

  private forget(): void {
    this.waiting = null
  }

  private request(entity: Entity): void {
    const teleport = entity.get(TeleportComponent)
    if (!teleport) return
    const { targetMapId, targetTileX, targetTileY, facing } = teleport
    this.events.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId, targetTileX, targetTileY, facing })
    this.logger.info(`[TeleportSystem] teleport requested → ${targetMapId} (${targetTileX}, ${targetTileY})`)
  }
}
