import { bodyOf } from '../services/body-name.ts'
import { type Entity, type EventEmitter, type Scene, System, SystemPriority, SystemType, type World } from 'excalibur'
import { heroOf, heroesIn } from '../services/heroes.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { refreshFigure } from '../services/figure-picture.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { isSurroundedBySurface, tilePropertiesAt } from '../services/tile-surface.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import type { HoldsMap } from '../utils/holds-map.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How fast the hero swims, as a share of how fast it walks. */
const SWIM_SPEED_FACTOR = 0.5

/**
 * How deep water is, in tiles. Half a tile leaves head and shoulders of a
 * hero two tiles tall; three quarters already covered the eyes.
 */
const SWIM_DEPTH_TILES = 0.5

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
 * It is the hero who stepped there, and the friend who comes along. Nothing goes on the wire.
 */
export class SwimSystem extends System implements HoldsMap {
  /**
   * Set up before `PlayerSystem`, which asks as it is set up whether a hero can stand where
   * they were saved: as long as nobody swims, deep water is a wall.
   */
  public static priority = SystemPriority.Highest
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private hasMap = true

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.WALKED_ONTO_TILE, ({ playerId, tileX, tileY, properties }) => {
        this.stand(playerId, this.effectAt(tileX, tileY, properties.surface))
      }),
      this.events.on(EngineEvent.PLAYER_ARRIVED, ({ playerId, tileX, tileY }) => {
        const { surface } = tilePropertiesAt(this.mapResource, tileX, tileY)
        this.stand(playerId, this.effectAt(tileX, tileY, surface))
      }),
      // Whoever comes along with the hero swims as they do.
      this.events.on(EngineEvent.NPC_TILE_CHANGED, ({ who }) => {
        const friend = bodyOf(scene, who)
        const at = friend?.has(CompanionComponent) && friend.get(TileTransformComponent)
        if (!friend || !at) return
        const { surface } = tilePropertiesAt(this.mapResource, at.tileX, at.tileY)
        this.apply(friend, this.effectAt(at.tileX, at.tileY, surface))
        refreshFigure(friend)
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        this.mapResource.setSwimming(Boolean(running))
        if (!running) for (const hero of heroesIn(scene)) this.apply(hero, null)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.hasMap) this.mapResource.setSwimming(false)
    this.scene = null
  }

  public holdMap(isHeld: boolean): void {
    this.hasMap = isHeld
    this.mapResource.setSwimming(isHeld && this.scene !== null && isRuntimeModeActive(this.scene))
  }

  public onUpdate(_elapsed: number): void {
    // Reactive — work happens in the event subscriptions.
  }

  /** What the ground at the tile does to a hero, `null` for nothing. */
  private effectAt(tileX: number, tileY: number, surface: unknown): GroundEffect | null {
    if (surface !== WATER) return null
    const open = isSurroundedBySurface(this.mapResource, tileX, tileY, WATER)
    const tileHeight = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    return { speedFactor: SWIM_SPEED_FACTOR, sunkPx: open ? SWIM_DEPTH_TILES * tileHeight : 0 }
  }

  private stand(playerId: string, effect: GroundEffect | null): void {
    const hero = this.scene && heroOf(this.scene, playerId)
    if (hero) this.apply(hero, effect)
  }

  private apply(hero: Entity, effect: GroundEffect | null): void {
    const now = hero.get(GroundEffectComponent)
    if (now?.speedFactor === effect?.speedFactor && now?.sunkPx === effect?.sunkPx) return
    if (now) hero.removeComponent(GroundEffectComponent, true)
    if (effect) hero.addComponent(new GroundEffectComponent(effect.speedFactor, effect.sunkPx))
  }
}
