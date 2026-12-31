import { sayHit } from '../services/body-name.ts'
import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { ArmedComponent } from '../components/armed.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { HurtboxComponent } from '../components/hurtbox.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { StatsComponent } from '../components/stats.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { WeaponComponent } from '../components/weapon.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFoot, type FootPoint } from '../services/actor-tile.ts'
import { looksOn } from '../services/looks-on.ts'
import { liftedByOther } from '../services/other-button.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { offerTouchVerb } from '../services/scene-touch.ts'
import { whoPlaysHere } from '../services/whose-eyes.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import {
  combatSession,
  heroFight,
  facingVector,
  isInSwing,
  isInvulnerable,
  type Swing,
  swingMs,
  swingReach,
  weaponAtHand,
} from '../utils/combat.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'

type HurtboxQuery = Query<typeof HurtboxComponent>

/**
 * The hero's swing: reads the attack button and emits `DAMAGE_DEALT` for
 * every hurtbox in front of the player that `isInSwing` says it clips.
 *
 * **Input comes from {@link InputSourceComponent}, never the keyboard**
 * (transport rule 3) — the button's rising edge is detected against
 * `HeroFightComponent.attackWasHeld`, exactly as `PlayerSystem`
 * detects the action button's against `PlayerActorComponent`.
 *
 * It takes the button off a touch screen while the hero has nothing to swing.
 *
 * Gated on `RuntimeModeComponent` like `PlayerSystem` — pressing X while
 * editing must move nothing.
 *
 * The device a player sits at shows their swing in the frame they press, also where another
 * device leads the run and says later whom it hit.
 */
export class MeleeAttackSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private scene: Scene | null = null
  private hurtboxQuery: HurtboxQuery | null = null
  /** Scratch, so measuring allocates nothing. */
  private readonly heroFeet: FootPoint = { x: 0, y: 0 }
  private readonly feet: FootPoint = { x: 0, y: 0 }

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.hurtboxQuery = world.queryManager.createQuery([HurtboxComponent])
  }

  public onUpdate(): void {
    const scene = this.scene
    if (!scene || !this.hurtboxQuery) return

    if (!isRuntimeModeActive(scene)) {
      // Outside runtime the button is released, so re-entering Play cannot inherit a half-pressed edge.
      for (const hero of heroesIn(scene)) heroFight(hero).attackWasHeld = false
      return
    }

    const { nowMs } = combatSession(scene)
    const mine = heroOf(scene, whoPlaysHere(scene, this.localPlayerId))
    if (mine) offerTouchVerb(scene, 'attack', weaponAtHand(mine) !== null)
    for (const hero of heroesIn(scene)) {
      const isArmed = weaponAtHand(hero) !== null
      if (isArmed && !hero.has(ArmedComponent)) hero.addComponent(new ArmedComponent())
      else if (!isArmed) hero.removeComponent(ArmedComponent, true)
      this.swing(scene, hero, nowMs)
    }
  }

  /** Strike when the player of `hero` has just pressed the button and the last swing is over. */
  private swing(scene: Scene, hero: Actor, nowMs: number): void {
    const input = hero.get(InputSourceComponent)
    if (!input) return
    const fight = heroFight(hero)
    const pressed = input.attackHeld && !fight.attackWasHeld
    fight.attackWasHeld = input.attackHeld
    // With a thing over the head there is no hand to strike with.
    if (!pressed || nowMs < fight.nextSwingAtMs || hero.has(CarriesComponent)) return
    const weapon = weaponAtHand(hero)
    // It lifts what they stand before, and no enemy is near.
    if (!weapon || liftedByOther(scene, this.mapResource, hero)) return

    // What is held decides reach and time; the weapon stays the licence to swing and the damage.
    const reachTiles = swingReach(hero, weapon)
    fight.nextSwingAtMs = nowMs + swingMs(hero, weapon)
    this.turnToEnemy(hero, reachTiles, input)
    this.strike(hero, weapon, reachTiles, nowMs)
  }

  /**
   * Whoever strikes means the enemy beside them: a hit has thrown the hero past it, or it has
   * walked round them. They turn to the nearest one in reach, but not against the way
   * the player walks, and not away from one they already look at.
   */
  private turnToEnemy(player: Actor, reachTiles: number, { moveX, moveY }: InputSourceComponent): void {
    const hero = player.get(PlayerActorComponent)
    if (!hero) return
    const from = actorFoot(player, this.heroFeet)
    const { width, height } = this.tile()
    let nearest = Number.POSITIVE_INFINITY
    let wanted = hero.facing
    for (const enemy of this.hurtboxQuery?.entities ?? []) {
      if (!enemy.has(HostileComponent) || enemy.has(CompanionComponent)) continue
      if (enemy.get(StatsRuntimeComponent)?.hp === 0) continue
      const at = actorFoot(enemy as Actor, this.feet)
      const reaches = (facing: Facing) => isInSwing({ from, facing, reachTiles }, at, width, height)
      if (reaches(hero.facing)) return
      const away = Math.hypot(at.x - from.x, at.y - from.y)
      if (away >= nearest) continue
      const facing = facingsTo(at.x - from.x, at.y - from.y).find((way) => {
        const { x, y } = facingVector(way)
        return x * moveX + y * moveY >= 0 && reaches(way)
      })
      if (!facing) continue
      nearest = away
      wanted = facing
    }
    hero.facing = wanted
  }

  private tile(): { width: number; height: number } {
    const { tileWidth, tileHeight } = this.mapResource.mapData ?? {}
    return {
      width: tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
      height: tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    }
  }

  /** Emit a hit for every hurtbox inside the swing. */
  private strike(player: Actor, weapon: WeaponComponent, reachTiles: number, nowMs: number): void {
    const facing = player.get(PlayerActorComponent)?.facing ?? 'down'
    const { width, height } = this.tile()
    const swing: Swing = { from: actorFoot(player, this.heroFeet), facing, reachTiles }

    const playerId = player.get(PlayerComponent)?.playerId
    if (playerId !== undefined) this.events.emit(EngineEvent.ATTACK_SWUNG, { playerId, sound: weapon.sound })

    // Whom it hits is for the device that leads to say.
    if (!this.scene || looksOn(this.scene)) return
    const amount = weapon.damage + (player.get(StatsComponent)?.attack ?? 0)

    for (const target of this.hurtboxQuery?.entities ?? []) {
      // A swing never hits a hero, its owner or another player's, nor who comes along with them.
      if (target.has(PlayerComponent) || target.has(CompanionComponent)) continue
      const actor = target as Actor
      if (!actor.pos) continue
      if (!isInSwing(swing, actorFoot(actor, this.feet), width, height)) continue
      if (isInvulnerable(target, nowMs)) continue
      sayHit(this.events, { target, source: player, amount })
    }
  }
}

/** The two ways somebody can look who has a thing `dx`, `dy` from them, the better one first. */
function facingsTo(dx: number, dy: number): Facing[] {
  const across: Facing = dx < 0 ? 'left' : 'right'
  const along: Facing = dy < 0 ? 'up' : 'down'
  return Math.abs(dx) > Math.abs(dy) ? [across, along] : [along, across]
}
