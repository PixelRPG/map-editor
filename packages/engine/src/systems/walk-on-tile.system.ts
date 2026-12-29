import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { tilePropertiesAt } from '../services/tile-surface.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Reacts to `player-tile-changed` events by resolving the
 * destination tile's {@link TileProperties} and emitting
 * `walked-onto-tile` with the resolved data.
 *
 * Listeners (audio bus, encounter system, blocker system) get a
 * uniform payload regardless of which sprite-set the tile came
 * from. This is the layer where "water-tiles play splash sounds
 * project-wide" actually works.
 *
 * The lookup itself is {@link tilePropertiesAt}, which anyone who has to
 * know the ground without a step (an arrival) asks directly.
 */
export class WalkOnTileSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.subscriptions.add(
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId, tileX, tileY }) => {
        const properties = tilePropertiesAt(this.mapResource, tileX, tileY)
        this.events.emit(EngineEvent.WALKED_ONTO_TILE, {
          playerId,
          tileX,
          tileY,
          properties: properties as unknown as Record<string, unknown>,
        })
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    // Reactive — work happens in the event subscription.
  }
}
