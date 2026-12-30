import { type Actor, CollisionType, type Scene } from 'excalibur'
import { LedBodyComponent } from '../components/led-body.component.ts'
import { LooksOnComponent } from '../components/looks-on.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { FOOT_COLLIDER_HEIGHT } from '../services/actor-tile.ts'
import { isRoomFor } from '../services/foot-room.ts'
import { heroOf } from '../services/heroes.ts'
import { around } from '../services/walk-way.ts'
import { SessionState } from '../utils/session-state.ts'
import type { Spot } from './gone-again.ts'
import type { Place } from './messages.ts'

/** So many frames it takes until a hero a scene has taken is where the picture has them. */
const EASED_IN_FRAMES = 12

/**
 * The body of the hero somebody plays at this device, in a scene another device leads:
 * it goes by itself (`OwnHero`), until a scene of the story takes it or it sits out.
 */
export class OwnBody {
  /** Where they were when a scene took them. */
  private glidesFrom: { readonly x: number; readonly y: number; share: number } | null = null

  constructor(
    private readonly scene: Scene,
    private readonly map: MapResource,
  ) {}

  /** `null` = nobody plays here, or they have no hero here now. */
  get actor(): Actor | null {
    const { plays } = SessionState.get(this.scene, LooksOnComponent) ?? {}
    return heroOf(this.scene, plays ?? null)
  }

  /** Whether no wall and nobody stops the feet of `hero` anywhere in the box from one place to the other. */
  isFree(hero: Actor, from: Spot, to: Spot): boolean {
    const { footOffsetY = 0, footHalfX = 0 } = hero.get(PlayerActorComponent) ?? {}
    const feet = ({ x, y }: Spot) => ({ x, y: y + footOffsetY, halfX: footHalfX, halfY: FOOT_COLLIDER_HEIGHT / 2 })
    return isRoomFor(this.map, around(feet(from), feet(to)))
  }

  /** A scene walks them or they sit out, so they are where the leader has them, like everybody else; or no more. */
  lead(isLed: boolean): void {
    const { actor } = this
    if (!actor || isLed === actor.has(LedBodyComponent)) return
    if (isLed) actor.addComponent(new LedBodyComponent())
    else actor.removeComponent(LedBodyComponent, true)
    actor.body.collisionType = isLed ? CollisionType.PreventCollision : CollisionType.Active
    actor.vel.setTo(0, 0)
    this.glidesFrom = isLed ? { x: actor.pos.x, y: actor.pos.y, share: 1 } : null
  }

  /** They were ahead of the picture, and come into it without a jump. */
  eased(place: Place): Place {
    const from = this.glidesFrom
    if (place.restMs > 0) this.glidesFrom = null
    if (!from || place.restMs > 0) return place
    from.share -= 1 / EASED_IN_FRAMES
    if (from.share <= 0) this.glidesFrom = null
    const share = Math.max(0, from.share)
    return { ...place, x: place.x + (from.x - place.x) * share, y: place.y + (from.y - place.y) * share }
  }
}
