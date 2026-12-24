import { type Entity, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isSurroundedBySurface, tilePropertiesAt } from '../services/tile-surface.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How fast the hero swims, as a share of how fast it walks. */
export const SWIM_SPEED_FACTOR = 0.5

/**
 * How deep water is, in tiles. Half a tile leaves head and shoulders of a
 * hero two tiles tall; three quarters already covered the eyes.
 */
export const SWIM_DEPTH_TILES = 0.5

const WATER = 'water'

type GroundEffect = Pick<GroundEffectComponent, 'speedFactor' | 'sunkPx'>

/**
 * A hero whose tile has `surface: 'water'` swims: it carries a
 * {@link GroundEffectComponent} until it stands on anything else or the
 * run ends. Where the water is open, with water on all eight sides too, it
 * also sinks in; next to land it wades, because half of a shore tile is
 * grass and a hero cut off there would stick in the meadow.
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
      this.events.on(EngineEvent.WALKED_ONTO_TILE, ({ tileX, tileY, properties }) => {
        this.stand(this.effectAt(scene, tileX, tileY, properties.surface))
      }),
      this.events.on(EngineEvent.PLAYER_ARRIVED, ({ tileX, tileY }) => {
        const { surface } = tilePropertiesAt(this.mapResource, scene, tileX, tileY)
        this.stand(this.effectAt(scene, tileX, tileY, surface))
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        this.mapResource.setSwimming(Boolean(running))
        if (!running) this.stand(null)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.mapResource.setSwimming(false)
    this.heroes = null
  }

  public onUpdate(_elapsed: number): void {
    // Reactive — work happens in the event subscriptions.
  }

  /** What the ground at the tile does to a hero, `null` for nothing. */
  private effectAt(scene: Scene, tileX: number, tileY: number, surface: unknown): GroundEffect | null {
    if (surface !== WATER) return null
    const open = isSurroundedBySurface(this.mapResource, scene, tileX, tileY, WATER)
    const tileHeight = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    return { speedFactor: SWIM_SPEED_FACTOR, sunkPx: open ? SWIM_DEPTH_TILES * tileHeight : 0 }
  }

  private stand(effect: GroundEffect | null): void {
    for (const hero of this.heroes?.entities ?? []) this.apply(hero as Entity, effect)
  }

  private apply(hero: Entity, effect: GroundEffect | null): void {
    const now = hero.get(GroundEffectComponent)
    if (now?.speedFactor === effect?.speedFactor && now?.sunkPx === effect?.sunkPx) return
    if (now) hero.removeComponent(GroundEffectComponent, true)
    if (effect) hero.addComponent(new GroundEffectComponent(effect.speedFactor, effect.sunkPx))
  }
}
