import { sayHit } from '../services/body-name.ts'
import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { heroOf, standingHeroes } from '../services/heroes.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { FriendFightComponent } from '../components/friend-fight.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { HurtboxComponent } from '../components/hurtbox.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFoot, type FootPoint, type TileCoord } from '../services/actor-tile.ts'
import { isWayClear } from '../services/clear-way.ts'
import { turnFigure } from '../services/figure-picture.ts'
import { friendLine, isSameTile } from '../services/friend-line.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import type { EngineEventMap } from '../types/index.ts'
import { combatSession, facingToward, isInvulnerable } from '../utils/combat.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'

/** How near the hero an enemy has to be, in tiles. So a friend never runs far, and picks no fight of their own. */
const NEAR_HERO_TILES = 3
/** From how far a friend hits, in tiles: from any tile beside the one the enemy is on. */
const HIT_TILES = 1.6
/**
 * One heart every two seconds, whatever the friend is made of. The weakest hero
 * takes that with each swing and swings four times a second, so it is a help and
 * the fight stays the hero's. It is enough for a hero without a sword.
 */
const FRIEND_DAMAGE = 1
export const FRIEND_HIT_EVERY_MS = 2000
/** Three friends hit one after the other: at once, a small enemy would be gone at the first touch. */
const FRIENDS_TAKE_TURNS_MS = 600

/**
 * A friend who helps (`FriendRecord.helps`) goes for an enemy near the hero they
 * came along with, hits it from beside and comes back into the line.
 *
 * This only says where the friend should be (`CompanionComponent.post`);
 * `CompanionSystem` walks them there and back. They go straight or not at all:
 * with a wall between, they stay with the hero.
 *
 * Nobody hunts or hurts a friend (`HostileAiSystem`, `MeleeAttackSystem`). A hit
 * is a `DAMAGE_DEALT` like the hero's, so a beaten enemy drops, pays and counts
 * the same.
 *
 * While somebody talks or a scene plays, friends hold still like the hero: the
 * list of an enemy that is beaten then would not run.
 */
export class FriendFightSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null
  private friends: Query<typeof CompanionComponent> | null = null
  private foes: Query<typeof HostileComponent | typeof HurtboxComponent> | null = null
  /** Scratch, so measuring allocates nothing. */
  private readonly heroFeet: FootPoint = { x: 0, y: 0 }
  private readonly feet: FootPoint = { x: 0, y: 0 }
  private readonly foeFeet: FootPoint = { x: 0, y: 0 }

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.friends = world.queryManager.createQuery([CompanionComponent])
    this.foes = world.queryManager.createQuery([HostileComponent, HurtboxComponent])
  }

  public dispose(): void {
    this.scene = null
    this.friends = null
    this.foes = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene || !this.friends?.entities.length || !isRuntimeModeActive(scene)) return
    const line = friendLine(this.friends.entities)
    const mayFight = !SessionState.get(scene, ControlLockComponent)
    const nowMs = combatSession(scene).nowMs
    for (const friend of line) {
      const state = friend.get(CompanionComponent)
      const at = friend.get(TileTransformComponent)
      if (!state || !at || state.walking) continue
      const hero = heroOf(scene, state.playerId)
      const isFree = mayFight && hero && state.home.helps === true && !state.waits && !friend.has(MoveRouteComponent)
      const fight = isFree ? this.nearestFight(friend, hero, at, this.takenBeside(scene, friend, line)) : null
      state.post = fight?.post ?? null
      if (fight && isSameTile(at, fight.post)) this.hit(friend, fight.foe, nowMs, line)
    }
  }

  /** The tiles of all heroes on their feet and of the other friends. */
  private takenBeside(scene: Scene, friend: Actor, line: readonly Actor[]): TileCoord[] {
    const heroes = standingHeroes(scene).map((hero) => this.tileOf(actorFoot(hero, this.heroFeet)))
    const others = line.flatMap((other) => (other === friend ? [] : (other.get(TileTransformComponent) ?? [])))
    return [...heroes, ...others]
  }

  /** The nearest enemy this friend can get at near `hero`, and the tile to hit it from. */
  private nearestFight(
    friend: Actor,
    hero: Actor,
    at: TileCoord,
    taken: readonly TileCoord[],
  ): { foe: Actor; post: TileCoord } | null {
    let nearest: { foe: Actor; post: TileCoord } | null = null
    let least = Number.POSITIVE_INFINITY
    actorFoot(friend, this.feet)
    actorFoot(hero, this.heroFeet)
    for (const entity of this.foes?.entities ?? []) {
      if (!entity.isActive || entity.has(CompanionComponent)) continue
      const foe = entity as Actor
      actorFoot(foe, this.foeFeet)
      if (this.tilesBetween(this.heroFeet, this.foeFeet) > NEAR_HERO_TILES) continue
      const away = this.tilesBetween(this.feet, this.foeFeet)
      if (away >= least) continue
      const post = this.postBeside(at, away, taken)
      if (!post) continue
      nearest = { foe, post }
      least = away
    }
    return nearest
  }

  /** Where to hit the enemy at `foeFeet` from: where the friend is, else the nearest free tile beside it. */
  private postBeside(at: TileCoord, away: number, taken: readonly TileCoord[]): TileCoord | null {
    const foe = this.tileOf(this.foeFeet)
    const isOpen = (x: number, y: number) => isTileOpen(this.mapResource, x, y, true)
    const isFree = (tile: TileCoord) => !taken.some((other) => isSameTile(other, tile))
    const isFoes = (x: number, y: number) => x === foe.tileX && y === foe.tileY
    if (away <= HIT_TILES && isFree(at) && isWayClear(at, foe, (x, y) => isFoes(x, y) || isOpen(x, y))) return at
    const { tileX, tileY } = foe
    const farness = (tile: TileCoord) => Math.hypot(tile.tileX - at.tileX, tile.tileY - at.tileY)
    const beside = [
      { tileX: tileX - 1, tileY },
      { tileX: tileX + 1, tileY },
      { tileX, tileY: tileY - 1 },
      { tileX, tileY: tileY + 1 },
    ]
    return (
      beside
        .filter((tile) => isFree(tile) && isOpen(tile.tileX, tile.tileY) && isWayClear(at, tile, isOpen))
        .sort((a, b) => farness(a) - farness(b))[0] ?? null
    )
  }

  private hit(friend: Actor, foe: Actor, nowMs: number, line: readonly Actor[]): void {
    turnFigure(friend, this.mapResource, facingToward(friend, foe))
    let fight = friend.get(FriendFightComponent)
    if (!fight) {
      fight = new FriendFightComponent()
      friend.addComponent(fight)
    }
    if (nowMs < fight.nextHitAtMs || isInvulnerable(foe, nowMs)) return
    const lastHitAtMs =
      Math.max(...line.map((one) => one.get(FriendFightComponent)?.nextHitAtMs ?? 0)) - FRIEND_HIT_EVERY_MS
    if (nowMs < lastHitAtMs + FRIENDS_TAKE_TURNS_MS) return
    fight.nextHitAtMs = nowMs + FRIEND_HIT_EVERY_MS
    sayHit(this.events, { target: foe, source: friend, amount: FRIEND_DAMAGE })
  }

  private tileOf({ x, y }: FootPoint): TileCoord {
    const { width, height } = this.tileSize()
    return { tileX: Math.floor(x / width), tileY: Math.floor(y / height) }
  }

  private tilesBetween(a: FootPoint, b: FootPoint): number {
    const { width, height } = this.tileSize()
    return Math.hypot((a.x - b.x) / width, (a.y - b.y) / height)
  }

  private tileSize(): { width: number; height: number } {
    const map = this.mapResource.mapData
    return {
      width: map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
      height: map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    }
  }
}
