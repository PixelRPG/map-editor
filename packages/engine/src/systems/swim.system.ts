import { type Entity, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { tilePropertiesAt } from '../services/tile-surface.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How fast the hero swims, as a share of how fast it walks. */
export const SWIM_SPEED_FACTOR = 0.5

/**
 * A hero whose tile has `surface: 'water'` swims: it carries a
 * {@link GroundEffectComponent} until it stands on anything else or the
 * run ends.
 *
 * Asked on a tile step (`WALKED_ONTO_TILE`) and once on arrival
 * (`PLAYER_ARRIVED`: a run that begins, a door, a loaded save), where
 * nobody stepped anywhere. A tile painted under a hero who stands still
 * counts from its next step.
 *
 * Only this scene's hero, which is the person at this machine: everyone's
 * own game slows its own hero, and nothing goes on the wire.
 */
export class SwimSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private heroes: Query<typeof PlayerComponent> | null = null

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.heroes = world.queryManager.createQuery([PlayerComponent])
    this.subscriptions.add(
      this.events.on(EngineEvent.WALKED_ONTO_TILE, ({ properties }) => this.stand(properties.surface === 'water')),
      this.events.on(EngineEvent.PLAYER_ARRIVED, ({ tileX, tileY }) => {
        this.stand(tilePropertiesAt(this.mapResource, scene, tileX, tileY).surface === 'water')
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        if (!running) this.stand(false)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.heroes = null
  }

  public onUpdate(_elapsed: number): void {
    // Reactive — work happens in the event subscriptions.
  }

  private stand(inWater: boolean): void {
    for (const hero of this.heroes?.entities ?? []) this.apply(hero as Entity, inWater)
  }

  private apply(hero: Entity, inWater: boolean): void {
    if (!inWater) hero.removeComponent(GroundEffectComponent, true)
    else if (!hero.has(GroundEffectComponent)) hero.addComponent(new GroundEffectComponent(SWIM_SPEED_FACTOR))
  }
}
