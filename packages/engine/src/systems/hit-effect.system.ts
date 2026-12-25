import {
  Actor,
  CollisionType,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { DepthSortComponent } from '../components/depth-sort.component.ts'
import { HitBlinkComponent } from '../components/hit-blink.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { InvulnerableUntilComponent } from '../components/invulnerable-until.component.ts'
import { OpacityFactorComponent } from '../components/opacity-factor.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SwingArcComponent } from '../components/swing-arc.component.ts'
import { WeaponComponent } from '../components/weapon.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFoot, type FootPoint } from '../services/actor-tile.ts'
import { depthZ } from '../services/depth-sort.ts'
import { STILL_STEP, SWING_STEPS, type SwingArcGraphic, swingArcGraphic } from '../services/swing-arc.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession, findPlayerActor, swingReach } from '../utils/combat.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How long the streak of a swing is seen: shorter than the quickest swing takes. */
export const ARC_MS = 144
/** One half of a blink. Two blinks are away, there, away, there. */
export const BLINK_HALF_MS = 70
const BLINK_MS = BLINK_HALF_MS * 4
/** Never quite gone, so the eye does not lose the enemy. */
const AWAY_OPACITY = 0.2
/** The hero blinks for as long as nothing hurts, slower and never as faint: the player steers them meanwhile. */
export const HERO_BLINK_HALF_MS = 130
const HERO_AWAY_OPACITY = 0.35
/** The one still picture of a hit, for somebody who wants no motion. */
const STILL_OPACITY = 0.5

/**
 * Shows a fight: a short streak in front of the hero who swings, and an enemy
 * that is hit blinks twice. The hero blinks for as long as nothing hurts them:
 * after a hit, on getting up, after going on from a save. With reduced motion
 * each is one still picture.
 *
 * Neither touches the picture a figure shows, which belongs to its walk: the
 * streak is an actor of its own, the blink is the figure's opacity. All of it
 * goes by the combat clock, so it stands still in a pause.
 */
export class HitEffectSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  /** Each picture is drawn once per run and map. */
  private readonly pictures = new Map<string, SwingArcGraphic | null>()
  private scene: Scene | null = null
  private arcs: Query<typeof SwingArcComponent> | null = null
  private blinking: Query<typeof HitBlinkComponent> | null = null
  private untouchable: Query<typeof InvulnerableUntilComponent> | null = null
  /** Scratch, so following the hero allocates nothing. */
  private readonly feet: FootPoint = { x: 0, y: 0 }

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.arcs = world.queryManager.createQuery([SwingArcComponent])
    this.blinking = world.queryManager.createQuery([HitBlinkComponent])
    this.untouchable = world.queryManager.createQuery([InvulnerableUntilComponent])
    // Whatever ends the grace, the hero is there again.
    this.untouchable.entityRemoved$.subscribe(this.showAgain)
    this.subscriptions.add(
      this.events.on(EngineEvent.ATTACK_SWUNG, ({ sourceId }) => {
        const hero = findPlayerActor(scene)
        if (hero?.id === sourceId) this.showSwing(scene, hero)
      }),
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ targetId }) => {
        const target = world.entityManager.getById(targetId)
        // A body that this hit has beaten is on its way out.
        if (!target?.isActive || !target.has(HostileComponent)) return
        const { nowMs } = combatSession(scene)
        const blink = target.get(HitBlinkComponent)
        if (blink) blink.startedAtMs = nowMs
        else target.addComponent(new HitBlinkComponent(nowMs))
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        if (!running) this.clear()
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.clear()
    this.untouchable?.entityRemoved$.unsubscribe(this.showAgain)
    this.untouchable = null
    this.pictures.clear()
    this.scene = null
    this.arcs = null
    this.blinking = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene || !this.arcs || !this.blinking) return
    this.blinkHero(scene)
    if (this.arcs.entities.length === 0 && this.blinking.entities.length === 0) return
    const { nowMs } = combatSession(scene)
    for (const entity of this.arcs.entities.slice()) this.moveArc(scene, entity as Actor, nowMs)
    for (const entity of this.blinking.entities.slice()) this.blink(entity as Actor, nowMs)
  }

  private readonly showAgain = (entity: Entity): void => {
    const shown = entity.get(OpacityFactorComponent)
    if (shown) shown.factor = 1
  }

  private showSwing(scene: Scene, hero: Actor): void {
    const weapon = hero.get(WeaponComponent)
    if (!weapon) return
    this.dropArcs()
    const tile = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    // The far edge of what the swing reaches, `isInSwing`.
    const radius = Math.round((swingReach(hero, weapon) + 0.5) * tile) - 4
    const facing = hero.get(PlayerActorComponent)?.facing ?? 'down'
    const { nowMs } = combatSession(scene)
    const arc = new Actor({ name: 'swing-arc', collisionType: CollisionType.PreventCollision })
    arc.addComponent(new SwingArcComponent(nowMs, facing, radius))
    scene.add(arc)
    this.moveArc(scene, arc, nowMs)
  }

  /** Keep the streak at the hero's feet, and draw the step it is at. */
  private moveArc(scene: Scene, arc: Actor, nowMs: number): void {
    const swing = arc.get(SwingArcComponent)
    const hero = findPlayerActor(scene)
    const age = swing ? nowMs - swing.startedAtMs : ARC_MS
    if (!swing || !hero || age >= ARC_MS) {
      scene.world.remove(arc, false)
      return
    }
    const at = actorFoot(hero, this.feet)
    arc.pos.x = Math.round(at.x)
    arc.pos.y = Math.round(at.y)
    arc.z = arcZ(hero, swing)
    const step = this.reducedMotion() ? STILL_STEP : Math.floor((age / ARC_MS) * SWING_STEPS)
    if (step === swing.step) return
    swing.step = step
    const picture = this.picture(swing, step)
    if (picture) arc.graphics.use(picture)
  }

  private picture({ facing, radius }: SwingArcComponent, step: number): SwingArcGraphic | null {
    const key = `${facing}:${radius}:${step}`
    const known = this.pictures.get(key)
    if (known !== undefined) return known
    const picture = swingArcGraphic(facing, radius, step)
    this.pictures.set(key, picture)
    return picture
  }

  private blink(enemy: Actor, nowMs: number): void {
    const age = nowMs - (enemy.get(HitBlinkComponent)?.startedAtMs ?? 0)
    if (age >= BLINK_MS) {
      enemy.graphics.opacity = 1
      enemy.removeComponent(HitBlinkComponent, true)
      return
    }
    const isAway = Math.floor(age / BLINK_HALF_MS) % 2 === 0
    enemy.graphics.opacity = this.reducedMotion() ? STILL_OPACITY : isAway ? AWAY_OPACITY : 1
  }

  /** `HeroOpacitySystem` puts the factor on the picture, for a hero may be see-through for another reason too. */
  private blinkHero(scene: Scene): void {
    for (const hero of this.untouchable?.entities.slice() ?? []) {
      if (!hero.has(PlayerActorComponent)) continue
      const { nowMs } = combatSession(scene)
      const left = (hero.get(InvulnerableUntilComponent)?.untilMs ?? 0) - nowMs
      // Counted from the end, so it ends on being there.
      const isAway = left > 0 && Math.floor(left / HERO_BLINK_HALF_MS) % 2 === 1
      const factor = left <= 0 ? 1 : this.reducedMotion() ? STILL_OPACITY : isAway ? HERO_AWAY_OPACITY : 1
      const shown = hero.get(OpacityFactorComponent)
      if (shown) shown.factor = factor
      else hero.addComponent(new OpacityFactorComponent(factor))
    }
  }

  private dropArcs(): void {
    for (const arc of this.arcs?.entities.slice() ?? []) this.scene?.world.remove(arc, false)
  }

  private clear(): void {
    this.dropArcs()
    for (const enemy of this.blinking?.entities.slice() ?? []) {
      ;(enemy as Actor).graphics.opacity = 1
      enemy.removeComponent(HitBlinkComponent, true)
    }
  }
}

/**
 * Over everybody the swing can meet, below what hangs over the map. A swing
 * away from the viewer goes behind the hero, whose head would be under it.
 */
function arcZ(hero: Actor, { facing }: SwingArcComponent): number {
  if (facing === 'up') return hero.z - 0.001
  const elevation = hero.get(DepthSortComponent)?.elevation ?? 0
  return depthZ({ plane: 'hero', depth: 'in-front', footY: 0, map: { top: 0, height: 0 }, elevation })
}
