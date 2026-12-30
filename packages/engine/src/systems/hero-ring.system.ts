import { Actor, CollisionType, type Graphic, type Scene, System, SystemType, vec, type World } from 'excalibur'
import { HeroRingComponent } from '../components/hero-ring.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { PlayerNumberComponent } from '../components/player-number.component.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroRingGraphic } from '../services/hero-ring.ts'
import { heroesIn } from '../services/heroes.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { seatsOf } from '../services/seats.ts'
import { playerNumbers } from '../utils/players.ts'

/**
 * Says who is who while several play: a ring in the colour of the player, with
 * their number, under the feet of each hero. A hero who is alone has none.
 *
 * The ring is a child of the hero, so it goes along by itself, and is on the
 * ground while the hero lunges or blinks.
 */
export class HeroRingSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private scene: Scene | null = null
  private readonly pictures = new Map<number, Graphic | null>()

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    const heroes = heroesIn(scene)
    const several = heroes.length > 1 && isRuntimeModeActive(scene)
    const numbers = playerNumbers(several ? seatsOf(scene.engine) : [])
    for (const hero of heroes) {
      this.ring(hero, several ? (hero.get(PlayerNumberComponent)?.number ?? numbers.get(whose(hero))) : undefined)
    }
  }

  /** Give `hero` the ring with that number, or take away what they have. */
  private ring(hero: Actor, number: number | undefined): void {
    const ring = hero.children.find((child) => child.has(HeroRingComponent))
    if (ring?.get(HeroRingComponent)?.number === number) return
    if (ring) hero.removeChild(ring)
    if (number !== undefined) hero.addChild(this.build(hero, number))
  }

  private build(hero: Actor, number: number): Actor {
    // Just under the hero, so it hides no face and no thing before it hides less of it than of them.
    // It begins just below the middle of the feet, so they stand in it and the number is before them.
    const pos = vec(0, (hero.get(PlayerActorComponent)?.footOffsetY ?? 0) + 1)
    const ring = new Actor({
      name: 'hero-ring',
      pos,
      z: -0.001,
      anchor: vec(0.5, 0),
      collisionType: CollisionType.PreventCollision,
    })
    ring.addComponent(new HeroRingComponent(number))
    const picture = this.pictures.get(number) ?? heroRingGraphic(number)
    this.pictures.set(number, picture)
    if (picture) ring.graphics.use(picture)
    return ring
  }
}
