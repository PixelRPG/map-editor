import {
  type Actor,
  type Entity,
  GraphicsComponent,
  type Query,
  type Scene,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { OpacityFactorComponent } from '../components/opacity-factor.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { adjacentTile, triggerAt } from '../services/trigger-at.ts'
import { SessionState } from '../utils/session-state.ts'

/** The hero in front of the thing they use: both can be made out. */
export const SEE_THROUGH_OPACITY = 0.5
/** From how much of a thing's picture on the hero is in the way: of a person, who is taller, the head still shows. */
const COVERED_SHARE = 0.8

/**
 * The only writer of the hero's opacity. Who wants the hero to blink sets an
 * {@link OpacityFactorComponent}.
 *
 * Whoever stands below a sign, a chest or a door has their head over it, for
 * the figure is taller than its tile. So they are see-through while the action
 * button reaches such a thing, and until they step or turn away: a chest shows
 * that it is open now, though there may be nothing left to do with it.
 */
export class HeroOpacitySystem extends System {
  /** After whatever moved the hero. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update

  private scene: Scene | null = null
  private heroes: Query<typeof PlayerComponent | typeof PlayerActorComponent> | null = null
  private things: Query<typeof TriggerComponent | typeof TileTransformComponent> | null = null
  /** What the hero reaches, and from where. */
  private reached: { readonly thing: Entity; readonly from: string } | null = null

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.heroes = world.queryManager.createQuery([PlayerComponent, PlayerActorComponent])
    this.things = world.queryManager.createQuery([TriggerComponent, TileTransformComponent])
  }

  public dispose(): void {
    this.scene = null
    this.heroes = null
    this.things = null
    this.reached = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    const hero = this.heroes?.entities[0] as Actor | undefined
    if (!scene || !hero) return
    const own = isRuntimeModeActive(scene) && this.isInTheWay(scene, hero) ? SEE_THROUGH_OPACITY : 1
    const opacity = own * (hero.get(OpacityFactorComponent)?.factor ?? 1)
    if (hero.graphics.opacity !== opacity) hero.graphics.opacity = opacity
  }

  private isInTheWay(scene: Scene, hero: Actor): boolean {
    const facing = hero.get(PlayerActorComponent)?.facing
    const session = SessionState.get(scene, PlayerSessionComponent)
    // Only what is above the hero on the screen is behind them.
    if (facing !== 'up' || !session || session.lastTileX === null || session.lastTileY === null) {
      this.reached = null
      return false
    }
    const from = `${session.lastTileX},${session.lastTileY}`
    if (this.reached?.from !== from || !this.reached.thing.isActive) {
      const { tileX, tileY } = adjacentTile(session.lastTileX, session.lastTileY, facing)
      const thing = this.things?.entities.find((entity) => triggerAt(entity, tileX, tileY, 'action-button'))
      this.reached = thing ? { thing, from } : null
    }
    return !!this.reached && covers(hero, this.reached.thing)
  }
}

/** Whether the picture of `hero` lies over so much of the one of `thing` that it cannot be made out. */
function covers(hero: Actor, thing: Entity): boolean {
  const graphics = thing.get(GraphicsComponent)
  if (!graphics?.current || !hero.graphics.current) return false
  const a = hero.graphics.bounds
  const b = graphics.bounds
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return width > 0 && height > 0 && width * height >= COVERED_SHARE * b.width * b.height
}
