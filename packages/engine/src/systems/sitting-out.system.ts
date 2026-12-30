import {
  type Actor,
  CollisionType,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorSpawnPosition } from '../services/actor-tile.ts'
import { type ArrivalWorld, arriveAt, letGoOfTiles, rememberStanding } from '../services/hero-arrival.ts'
import { placesBeside } from '../services/hero-places.ts'
import type { HeroStart } from '../services/hero-start.ts'
import { heroesIn, standingOf } from '../services/heroes.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { heartsBack, whoLeadsOn } from '../services/sitting-out.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { heroFight, spareHero } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type RestingHeroes = Query<typeof PlayerComponent | typeof SitsOutComponent>

/**
 * Who has no hearts while others play on sits out for a while (`SITS_OUT_MS`) and
 * comes back beside them with some of them (`heartsBack`). `DefeatSystem` says
 * who sits out; how they come back is here alone.
 *
 * Meanwhile they go along unseen: their place is always the one they would come
 * back to. So a save has them where the others are, their friends stay with
 * the group, and a door takes everybody.
 *
 * Everybody is back at once before a scene, a text or a question: nobody
 * is led or spoken to whom one does not see. So they are when whoever still stood
 * stops playing. A save changes nothing here; it writes them down as if they were back.
 */
export class SittingOutSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private resting: RestingHeroes | null = null

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.resting = world.queryManager.createQuery([PlayerComponent, SitsOutComponent])
    const { entityAdded$ } = this.resting
    const begin = (hero: Parameters<Parameters<typeof entityAdded$.subscribe>[0]>[0]) => {
      letGoOfTiles(this.world(scene), [hero as Actor])
      this.goAlong(scene, hero as Actor)
    }
    entityAdded$.subscribe(begin)
    this.subscriptions.add(
      () => entityAdded$.unsubscribe(begin),
      this.events.on(EngineEvent.EVERYBODY_WANTED, () => this.bringAll(scene)),
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        if (running) return
        for (const hero of this.whoRests()) standUp(hero)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.resting = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    if (!scene || !this.resting?.entities.length || !isRuntimeModeActive(scene)) return
    const first = whoLeadsOn(scene)
    if (!first) {
      // Whoever still stood has stopped playing.
      this.bringAll(scene)
      return
    }
    // The last one has fallen as well: the game is over, and nobody comes back into that picture.
    if (first.get(StatsRuntimeComponent)?.hp === 0) return
    for (const hero of this.whoRests()) {
      const rest = hero.get(SitsOutComponent)
      rest.leftMs -= elapsedMs
      if (rest.leftMs <= 0) this.bring(scene, hero)
      else this.goAlong(scene, hero)
    }
  }

  private whoRests(): Actor[] {
    return (this.resting?.entities.slice() ?? []) as Actor[]
  }

  private world(scene: Scene): ArrivalWorld {
    return { scene, mapResource: this.mapResource, events: this.events }
  }

  private bringAll(scene: Scene): void {
    for (const hero of this.whoRests()) this.bring(scene, hero)
  }

  private bring(scene: Scene, hero: Actor): void {
    const place = this.placeFor(scene, hero)
    const live = hero.get(StatsRuntimeComponent)
    if (live) live.hp = heartsBack(live.maxHp)
    standUp(hero)
    if (!hero.has(MoveRouteComponent)) arriveAt(this.world(scene), hero, place)
    // A button that was held all the while is no blow.
    heroFight(hero).attackWasHeld = true
    spareHero(scene, hero, true)
  }

  /** Where they come back: beside whoever leads on, or where they are when nobody else is left. */
  private placeFor(scene: Scene, hero: Actor): HeroStart {
    const first = whoLeadsOn(scene)
    if (!first) return standingOf(hero)
    const others = heroesIn(scene).filter((one) => one !== hero && one !== first)
    const [place] = placesBeside(scene, this.mapResource, standingOf(first), 1, others.map(standingOf))
    return place
  }

  /** Follow whoever leads on to their new tile. Without a step: nothing goes off under somebody who is not there. */
  private goAlong(scene: Scene, hero: Actor): void {
    const rest = hero.get(SitsOutComponent)
    const pc = hero.get(PlayerActorComponent)
    const { lastTileX: besideX, lastTileY: besideY } = whoLeadsOn(scene)?.get(PlayerActorComponent) ?? {}
    // A scene that nobody waits for may still walk them; they follow after it.
    if (!pc || typeof besideX !== 'number' || typeof besideY !== 'number' || hero.has(MoveRouteComponent)) return
    // Or whoever walks over their tile pushes them off it.
    hero.body.collisionType = CollisionType.PreventCollision
    if (rest.besideX === besideX && rest.besideY === besideY) return
    Object.assign(rest, { besideX, besideY })
    const { tileX, tileY, facing } = this.placeFor(scene, hero)
    const { tileWidth, tileHeight } = this.mapResource.mapData
    const { x, y } = actorSpawnPosition(tileX, tileY, pc.footOffsetY, tileWidth, tileHeight)
    hero.pos.setTo(x, y)
    hero.vel.setTo(0, 0)
    pc.facing = pc.lastFacing = facing ?? pc.facing
    pc.lastTileX = tileX
    pc.lastTileY = tileY
    rememberStanding(this.world(scene), hero)
  }
}

/** Off with the component, and they have a body again: at once, or once the scene that leads them lets go. */
function standUp(hero: Actor): void {
  hero.removeComponent(SitsOutComponent, true)
  const route = hero.get(MoveRouteComponent)
  if (route) route.collisionType = CollisionType.Active
  else hero.body.collisionType = CollisionType.Active
}
