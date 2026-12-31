import {
  type Actor,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { LookingUpComponent } from '../components/looking-up.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { hasBlockingRun } from '../services/blocking-run.ts'
import { bodyOf } from '../services/body-name.ts'
import { canTurn, facingOf, turnFigure } from '../services/figure-picture.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroOf, sitsOut, standingHeroes, tileStoodOn } from '../services/heroes.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { directionToward, FACING_OF } from '../utils/npc-walk.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** A hero this many tiles away, also diagonally, is near. */
export const LOOK_UP_TILES = 2
/** How long somebody still looks where the hero was. */
export const LOOK_BACK_MS = 800

/**
 * People with `npc-route.looksUp` look at a hero who comes near, and back when
 * the hero is gone. Of two heroes they stay with the first, until they are
 * spoken to by the other.
 *
 * A look begins when a hero arrives or somebody makes a step, the hero or they, so nothing is measured
 * while nobody is near. Only whoever looks at somebody
 * ({@link LookingUpComponent}) is asked each frame whether the hero is still there.
 *
 * A scene goes first: while a list holds the game up nobody turns by
 * themselves, and whoever a move route led or turned keeps that look until the
 * next step near them. So does a pose of its own, like somebody asleep, and a
 * sheet with one side only.
 *
 * It decides, and which way somebody looks crosses to whoever looks on.
 */
export class LookUpSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null
  private people: Query<typeof NpcRouteComponent> | null = null
  private looking: Query<typeof LookingUpComponent> | null = null
  private runs: Query<typeof ActionRunComponent> | null = null
  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.people = world.queryManager.createQuery([NpcRouteComponent])
    this.looking = world.queryManager.createQuery([LookingUpComponent])
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) for (const person of this.looking?.entities.slice() ?? []) forget(person)
      }),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId }) => this.heroCame(scene, playerId)),
      // Through a door, or where the game was saved: they are there without a step.
      this.events.on(EngineEvent.PLAYER_ARRIVED, ({ playerId }) => this.heroCame(scene, playerId)),
      this.events.on(EngineEvent.NPC_TILE_CHANGED, ({ who }) => {
        const walker = bodyOf(scene, who)
        if (!walker?.get(NpcRouteComponent)?.looksUp || this.isInScene()) return
        for (const hero of standingHeroes(scene)) this.notice(walker, hero)
      }),
      this.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId, by, playerId }) => {
        const person = by === 'action-button' && world.entityManager.getById(entityId)
        const hero = playerId !== undefined && heroOf(scene, playerId)
        if (person && hero) this.answer(person, hero)
      }),
      this.events.on(EngineEvent.MOVE_ROUTE_FINISHED, ({ entityId }) => {
        const led = world.entityManager.getById(entityId)
        if (led) forget(led)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.people = null
    this.looking = null
    this.runs = null
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    const looking = this.looking?.entities ?? []
    if (!scene || looking.length === 0 || !isRuntimeModeActive(scene) || this.isInScene()) return
    for (const person of looking.slice()) this.goOnLooking(scene, person as Actor, elapsedMs)
  }

  private heroCame(scene: Scene, playerId: string): void {
    const hero = heroOf(scene, playerId)
    if (hero && !this.isInScene()) for (const person of this.people?.entities ?? []) this.notice(person, hero)
  }

  /** Begin to look at `hero`, if they are near and nothing speaks against it. */
  private notice(person: Entity, hero: Actor): void {
    if (person.has(LookingUpComponent) || sitsOut(hero) || !isNear(person, hero)) return
    const at = person.get(TileTransformComponent)
    if (!at || !looksUp(person) || !canTurn(person as Actor, this.mapResource)) return
    const before = facingOf(person as Actor, this.mapResource)
    if (before) person.addComponent(new LookingUpComponent(whose(hero), before, at.tileX, at.tileY))
  }

  /** Whoever is spoken to looks at the one who speaks, at once: the talk is a scene. */
  private answer(person: Entity, hero: Actor): void {
    this.notice(person, hero)
    const look = person.get(LookingUpComponent)
    if (!look) return
    look.playerId = whose(hero)
    look.awayMs = 0
    this.turnTo(person as Actor, look, hero)
  }

  private goOnLooking(scene: Scene, person: Actor, elapsedMs: number): void {
    const look = person.get(LookingUpComponent)
    if (!look) return
    if (!looksUp(person)) {
      forget(person)
      return
    }
    let hero = heroOf(scene, look.playerId)
    if (!hero || sitsOut(hero) || !isNear(person, hero)) {
      hero = standingHeroes(scene).find((other) => isNear(person, other)) ?? null
      if (hero) look.playerId = whose(hero)
    }
    if (hero) {
      look.awayMs = 0
      this.turnTo(person, look, hero)
      return
    }
    look.awayMs += elapsedMs
    if (look.awayMs >= LOOK_BACK_MS) this.lookBack(person, look)
  }

  private turnTo(person: Actor, look: LookingUpComponent, hero: Actor): void {
    // A walker looks while they stand for it, and not in the middle of a step.
    if (look.holdMs <= 0 || person.get(NpcWalkComponent)?.moving) return
    const at = person.get(TileTransformComponent)
    const there = tileStoodOn(hero)
    if (!at || !there) return
    const dir = directionToward(there.tileX - at.tileX, there.tileY - at.tileY, false)
    if (dir >= 0) turnFigure(person, this.mapResource, FACING_OF[dir])
  }

  private lookBack(person: Actor, look: LookingUpComponent): void {
    forget(person)
    const at = person.get(TileTransformComponent)
    const isThere = at?.tileX === look.tileX && at.tileY === look.tileY
    if (isThere && !person.get(NpcWalkComponent)?.moving) turnFigure(person, this.mapResource, look.before)
  }

  private isInScene(): boolean {
    return hasBlockingRun(this.runs?.entities ?? [])
  }
}

/** Whether somebody is made to look up, and nobody else says where they look. Who follows the hero looks at them anyway. */
function looksUp(person: Entity): boolean {
  const route = person.get(NpcRouteComponent)
  if (!route?.looksUp || route.behavior === 'follow' || !person.isActive) return false
  return !person.has(CompanionComponent) && !person.has(MoveRouteComponent)
}

function isNear(person: Entity, hero: Actor): boolean {
  const at = person.get(TileTransformComponent)
  const there: TileCoord | null = tileStoodOn(hero)
  if (!at || !there) return false
  return Math.max(Math.abs(there.tileX - at.tileX), Math.abs(there.tileY - at.tileY)) <= LOOK_UP_TILES
}

/** They no longer look at anybody, and stay turned the way they are. */
function forget(person: Entity): void {
  person.removeComponent(LookingUpComponent, true)
}
