// combat-boundary-ok: 2026-12-30, removed when how long somebody blinks is told by a neutral component
import { type Actor, CollisionType, type Entity, type Scene } from 'excalibur'
import {
  CameraFocusComponent,
  CarriableComponent,
  CarriesComponent,
  CompanionComponent,
  ControlLockComponent,
  FigureComponent,
  GameSaveStateComponent,
  InvulnerableUntilComponent,
  LedBodyComponent,
  LedSkipComponent,
  LooksOnComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  PlayerNumberComponent,
  SitsOutComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
  TriggerFiredComponent,
  TurnComponent,
} from '../components/index.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import type { GameSaveRecord } from '../format/save-record.ts'
import type { GameSystemRuntimeContext } from '../game-systems/game-system-spec.ts'
import { actorTile } from '../services/actor-tile.ts'
import { sayMoved } from '../services/body-name.ts'
import { buildFriend } from '../services/build-friend.ts'
import { buildHero } from '../services/build-hero.ts'
import { standOn } from '../services/carrying.ts'
import { buildDroppedThing } from '../services/dropped-thing.ts'
import { standFigure, turnFigure, walkFigure } from '../services/figure-picture.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { placementById } from '../services/map-lookup.ts'
import { buildInRun } from '../services/presence.ts'
import { notePlaysElsewhere } from '../services/who-is-elsewhere.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import { BodyKeys, type ThingsSince } from './body-keys.ts'
import type { Spot } from './gone-again.ts'
import type { Cast, FloorTrace, OtherBody, Place, View } from './messages.ts'
import { OwnBody } from './own-body.ts'

const thingsInHands = (places: readonly Place[]): Set<number> =>
  new Set(places.flatMap(({ carries }) => (carries ? [carries.key] : [])))

/** What a scene that looks on is made with; the runtime context of a game system has it all. */
export type LedWorld = Pick<
  GameSystemRuntimeContext,
  | 'events'
  | 'mapResource'
  | 'entityLibrary'
  | 'componentRegistry'
  | 'localPlayerId'
  | 'languages'
  | 'locale'
  | 'plainTextLanguage'
  | 'findPlacement'
  | 'playerCharacter'
  | 'playerSpriteSet'
  | 'moreFigures'
>

/**
 * Puts into a scene that looks on what the leader says of theirs: who is there, where
 * they are, what the save record holds and what holds the picture. The
 * systems that `show` do the rest, as in any run.
 */
export class LedScene {
  private readonly keys: BodyKeys
  /** The numbers the leader gave to things that were placed after those of the map, by id. */
  private readonly late = new Map<string, number>()
  private readonly bodies = new Map<number, Actor>()
  /** The hero of the player at this device. */
  private readonly own: OwnBody
  /** The last word on how long somebody blinks: it is said again and again, and counts from when it was new. */
  private readonly blinks = new Map<number, number>()
  private givenBack: number | null = null

  /** `since`: what the leader built on this map before the scene was shown here (`Whole.since`). */
  constructor(
    readonly scene: Scene,
    private readonly world: LedWorld,
    since?: ThingsSince | null,
  ) {
    this.keys = new BodyKeys(world.mapResource.mapData, since)
    this.own = new OwnBody(scene, world.mapResource)
    this.lookAgain()
  }

  /**
   * Find the bodies of the things anew. An edit of the leader builds a thing again here, as
   * it does there, and that is another body for the same number. The leader says who is
   * there after every edit, so this is asked when that is heard.
   */
  private lookAgain(): void {
    for (const body of this.scene.world.entities) {
      if (!body.isActive || !isPlain(body)) continue
      const key = this.keyOf(body)
      if (key !== undefined && !this.isThere(key)) this.bodies.set(key, body as Actor)
    }
  }

  /** Say something to its systems, as the device that leads heard it. */
  say<E extends EngineEvent>(type: E, event: EngineEventMap[E]): void {
    this.world.events.emit(type, event)
  }

  /** The memory of the run is this from now on. */
  remember(record: GameSaveRecord): void {
    const store = SessionState.get(this.scene, GameSaveStateComponent)
    if (store?.commit((mine) => void Object.assign(mine, record))) SessionState.notifyMutation(this.scene, store)
  }

  /** So many play from now on. */
  count(playing: number): void {
    const store = SessionState.get(this.scene, GameSaveStateComponent)
    if (store?.countPlaying(playing)) SessionState.notifyMutation(this.scene, store)
  }

  /** That lies on the floor of this map from now on. */
  litter(lying: readonly FloorTrace[]): void {
    const mapId = this.world.mapResource.mapData.id
    const traces = { lying: lying.map((trace) => ({ ...trace, mapId })), shoes: {} }
    SessionState.get(this.scene, GameSaveStateComponent)?.leaveTraces(traces)
  }

  /** Bring whoever is there and was not. `places` says where. */
  bring({ away, others, elsewhere = [] }: Cast, places: readonly Place[]): void {
    const at = new Map(places.map((place) => [place.key, place]))
    const gone = new Set(away)
    for (const { key, is } of others) if ('thing' in is && key >= this.keys.size) this.late.set(is.thing, key)
    this.lookAgain()
    for (let key = 0; key < this.keys.size; key++) {
      if (!gone.has(key) && !this.isThere(key)) this.add(key, this.buildThing(this.keys.idOf(key)), at.get(key))
    }
    for (const { key, is } of others) {
      // One that is new only here has a key of a placed thing: no leader says that.
      if (key < this.keys.size) continue
      const known = this.isThere(key) ? this.bodies.get(key) : undefined
      const friend = known?.get(CompanionComponent)
      const numbered = known?.get(PlayerNumberComponent)
      if (numbered && 'hero' in is) Object.assign(numbered, { number: is.number, name: is.name })
      if (friend && 'friend' in is) Object.assign(friend, { home: is.friend, following: !is.hasLeft })
      if (!known) this.add(key, this.buildOther(is, at.get(key)), at.get(key))
      if ('hero' in is) this.putLevel(key, is.level)
    }
    notePlaysElsewhere(this.scene, elsewhere)
    this.watchSomebody()
  }

  /** Take away whoever is not there any more, and mark whose trigger goes off no more. */
  settle({ away, others, fired }: Cast): void {
    const staying = new Set(others.map(({ key }) => key))
    const gone = new Set(away)
    for (const [key, body] of this.bodies) {
      if (key < this.keys.size ? !gone.has(key) : staying.has(key)) continue
      this.bodies.delete(key)
      if (body.isActive) this.scene.world.entityManager.removeEntity(body)
    }
    for (const [id, key] of this.late) if (!staying.has(key)) this.late.delete(id)
    const spent = new Set(fired)
    for (const [key, body] of this.bodies) {
      if (spent.has(key) === body.has(TriggerFiredComponent)) continue
      if (spent.has(key)) body.addComponent(new TriggerFiredComponent())
      else body.removeComponent(TriggerFiredComponent, true)
    }
    this.watchSomebody()
  }

  /**
   * Everybody is there. `newest`, for a scene somebody plays in: the last word on
   * which tile each of them holds. The picture is late, but a wall must not be.
   */
  place(places: readonly Place[], newest?: readonly Place[]): void {
    const holds = newest && new Map(newest.map((place) => [place.key, place]))
    const own = this.own.actor
    const [inHands, soonInHands] = [thingsInHands(places), thingsInHands(newest ?? [])]
    for (const place of places) {
      const body = this.bodies.get(place.key)
      if (!body?.isActive) continue
      if (inHands.has(place.key)) {
        // On no tile, so its place says none that means something.
        const { tileX, tileY } = body.get(TileTransformComponent) ?? place
        this.put(body, { ...place, tileX, tileY })
        continue
      }
      const { tileX, tileY } = (soonInHands.has(place.key) ? undefined : holds?.get(place.key)) ?? place
      if (body === own && !body.has(LedBodyComponent)) {
        // Back from sitting out: they begin where the leader has them.
        if (body.has(SitsOutComponent) && place.restMs === 0) body.pos.setTo(place.x, place.y)
        this.putState(body, place)
      } else this.put(body, body === own ? this.own.eased(place) : { ...place, tileX, tileY })
    }
    this.putCarried(places)
  }

  /**
   * Every thing is over the head `places` have it over, or on the tile they have it on. That is
   * asked of the things and not of the heroes: one who is gone has let go of theirs as well.
   */
  private putCarried(places: readonly Place[]): void {
    const held = new Set<Actor>()
    for (const place of places) {
      const hero = this.bodies.get(place.key)
      const thing = place.carries ? this.bodies.get(place.carries.key) : undefined
      if (hero?.isActive) this.putOver(hero, thing?.isActive ? thing : null, place)
      if (thing) held.add(thing)
    }
    for (const place of places) {
      const thing = this.bodies.get(place.key)
      if (!thing?.isActive || !thing.has(CarriableComponent) || held.has(thing)) continue
      // With a tile it was over no head.
      if (thing.has(TileTransformComponent)) continue
      const { mapResource } = this.world
      const layerId = this.homeOf(thing)?.layerId ?? ''
      standOn(mapResource, thing, place, layerId)
    }
  }

  private putOver(hero: Actor, thing: Actor | null, { tileX, tileY, carries }: Place): void {
    const before = hero.get(CarriesComponent)
    const { isInReach = false, canBeThrown = false } = carries ?? {}
    const isSame = before?.isInReach === isInReach && before.canBeThrown === canBeThrown
    if (before ? before.thing === thing && isSame : !thing) return
    // Another one each time: whoever shows the word at the button hears of that.
    hero.removeComponent(CarriesComponent, true)
    if (!thing) return
    // Where it would go only the leader works out.
    const now = new CarriesComponent(thing, thing.get(TileTransformComponent)?.layerId ?? '', { tileX, tileY })
    now.isInReach = isInReach
    now.canBeThrown = canBeThrown
    now.isGivenBack = carries?.key === this.givenBack
    if (now.isGivenBack) this.givenBack = null
    thing.removeComponent(TileTransformComponent, true)
    hero.addComponent(now)
  }

  /** The hero of the player at this device, if they have one here now. */
  get ownHero(): Actor | null {
    return this.own.actor
  }

  /** The next time that thing is over a head it was not lifted, but never let go by the leader. */
  giveBack(key: number): void {
    this.givenBack = key
  }

  /** By which key the leader speaks of a thing of the map. */
  keyOf(thing: Entity): number | undefined {
    const id = thing.get(PlacementIdComponent)?.id ?? ''
    return this.keys.keyOf(id) ?? this.late.get(id)
  }

  /** What `places` say of the own hero. */
  placeOfOwn(places: readonly Place[]): Place | undefined {
    const own = this.own.actor
    return own ? places.find(({ key }) => this.bodies.get(key) === own) : undefined
  }

  /** See {@link OwnBody.lead}. */
  leadOwn(isLed: boolean): void {
    this.own.lead(isLed)
  }

  /** See {@link OwnBody.isFree}. */
  isFree(hero: Actor, from: Spot, to: Spot): boolean {
    return this.own.isFree(hero, from, to)
  }

  view({ focus, isLocked, turn, skip }: View): void {
    const { scene } = this
    const mapId = this.world.mapResource.mapData.id
    if (focus) SessionState.set(scene, new CameraFocusComponent(mapId, focus.tileX, focus.tileY, focus.easeMs))
    else SessionState.unset(scene, CameraFocusComponent)
    if (turn === undefined) SessionState.unset(scene, TurnComponent)
    else SessionState.set(scene, new TurnComponent(turn))
    if (skip) SessionState.set(scene, new LedSkipComponent(skip.number, skip.isWorth))
    else SessionState.unset(scene, LedSkipComponent)
    if (isLocked === (SessionState.get(scene, ControlLockComponent) !== null)) return
    if (isLocked) SessionState.set(scene, new ControlLockComponent())
    else SessionState.unset(scene, ControlLockComponent)
  }

  private isThere(key: number): boolean {
    return this.bodies.get(key)?.isActive === true
  }

  private add(key: number, body: Entity | null, place: Place | undefined): void {
    if (!body) return
    this.scene.add(body as Actor)
    this.bodies.set(key, body as Actor)
    this.blinks.delete(key)
    if (place) this.put(body as Actor, place)
    const hero = body.get(PlayerActorComponent)
    const playerId = body.get(PlayerComponent)?.playerId
    if (!hero || playerId === undefined) return
    const [tileX, tileY] = [hero.lastTileX ?? 0, hero.lastTileY ?? 0]
    this.world.events.emit(EngineEvent.PLAYER_ARRIVED, { playerId, tileX, tileY })
  }

  private homeOf(thing: Entity) {
    return placementById(this.world.mapResource.mapData, thing.get(PlacementIdComponent)?.id ?? '')
  }

  private buildThing(id: string | undefined): Entity | null {
    const { mapResource, entityLibrary, componentRegistry } = this.world
    const placement = placementById(mapResource.mapData, id ?? '')
    const definition = placement && resolvePlacementDefinition(placement, entityLibrary)
    if (!placement || !definition) return null
    return buildInRun(this.scene, placement, definition, mapResource, componentRegistry)
  }

  private buildOther(is: OtherBody['is'], place: Place | undefined): Entity | null {
    const { scene, world } = this
    const { mapResource, entityLibrary, componentRegistry } = world
    if ('drop' in is) return buildDroppedThing(scene, is.drop, mapResource, entityLibrary, componentRegistry)
    if ('thing' in is) return this.buildThing(is.thing)
    if ('friend' in is) return this.buildFriendOf(is.friend, is.hasLeft, place)
    const { tileX = 0, tileY = 0, facing } = place ?? {}
    const hero = buildHero(
      is.hero,
      { tileX, tileY, facing: facing ?? undefined },
      {
        mapResource,
        ...(world.moreFigures?.[is.number - 2] ?? {
          character: world.playerCharacter,
          spriteSet: world.playerSpriteSet,
        }),
        library: entityLibrary,
        registry: componentRegistry,
      },
    )
    hero.addComponent(new PlayerNumberComponent(is.number, is.name))
    if (is.hero === SessionState.get(scene, LooksOnComponent)?.plays) return hero
    hero.addComponent(new LedBodyComponent())
    // They stand where they do at the leader's, whatever wall that is in.
    hero.body.collisionType = CollisionType.PreventCollision
    return hero
  }

  private buildFriendOf(
    home: Extract<OtherBody['is'], { friend: unknown }>['friend'],
    hasLeft: boolean,
    place: Place | undefined,
  ): Entity | null {
    const { world } = this
    const { mapData } = world.mapResource
    const find = (mapId: string, placementId: string) =>
      mapId === mapData.id ? placementById(mapData, placementId) : world.findPlacement?.(mapId, placementId)
    const placement = find(home.mapId, home.placementId)
    const definition = placement && resolvePlacementDefinition(placement, world.entityLibrary)
    if (!placement || !definition) return null
    const { tileX, tileY } = place ?? placement
    const friend = buildFriend(this.scene, { home, placement, definition }, { tileX, tileY }, world, null)
    const state = friend.get(CompanionComponent)
    if (state) state.following = !hasLeft
    return friend
  }

  private put(body: Actor, place: Place): void {
    body.pos.x = place.x
    body.pos.y = place.y
    body.vel.setTo(0, 0)
    const hero = body.get(PlayerActorComponent)
    if (hero) this.putHero(body, hero, place)
    else this.putFigure(body, place)
    this.putState(body, place)
  }

  /** What only the leader knows, also of a hero who goes by themselves. */
  private putState(body: Actor, place: Place): void {
    this.putHearts(body, place)
    this.putBlink(body, place)
    this.putRest(body, place)
  }

  /** `PlayerSystem` turns this into the picture, and into the news of a new tile. */
  private putHero(body: Actor, hero: PlayerActorComponent, { facing, walks }: Place): void {
    if (facing) hero.facing = facing
    const led = body.get(LedBodyComponent)
    if (led) led.walks = walks
    if (hero.lastTileX !== null) return
    const { tileWidth, tileHeight } = this.world.mapResource.mapData
    const on = actorTile(body.pos.x, body.pos.y, hero.footOffsetY, tileWidth, tileHeight)
    hero.lastTileX = on.tileX
    hero.lastTileY = on.tileY
  }

  private putFigure(body: Actor, place: Place): void {
    const { facing, walks, posed, onFoot, tileX, tileY } = place
    const { mapResource, events } = this.world
    let led = body.get(LedBodyComponent)
    if (!led) {
      led = new LedBodyComponent()
      body.addComponent(led)
    }
    led.walks = walks
    led.onFoot = onFoot
    const figure = body.get(FigureComponent)
    if (facing && walks) walkFigure(body, mapResource, facing)
    else if (facing && posed) {
      // Back in the pose of its own, which only a walk leads to.
      if (!figure?.moving && figure?.facing !== facing) walkFigure(body, mapResource, facing)
      standFigure(body)
    } else if (facing && (!figure || figure.moving || figure.facing !== facing)) turnFigure(body, mapResource, facing)

    const at = body.get(TileTransformComponent)
    if (!at || (at.tileX === tileX && at.tileY === tileY)) return
    if (body.has(CarriableComponent) && !walks) {
      // It gave way. Only those who walk are asked in every frame what they are in front of.
      standOn(mapResource, body, place, at.layerId)
      return
    }
    at.tileX = tileX
    at.tileY = tileY
    sayMoved(events, body)
  }

  private putHearts(body: Actor, { hearts }: Place): void {
    const stats = body.get(StatsRuntimeComponent)
    if (!stats) return
    stats.maxHp = hearts?.maxHp ?? stats.maxHp
    stats.hp = hearts?.hp ?? stats.maxHp
  }

  /** Only to be read: how many hearts they have for it is said with their place. */
  private putLevel(key: number, level: number | undefined): void {
    const stats = this.bodies.get(key)?.get(StatsRuntimeComponent)
    if (stats) stats.level = level ?? stats.level
  }

  private putRest(body: Actor, { restMs }: Place): void {
    const rest = body.get(SitsOutComponent)
    if (restMs === 0) body.removeComponent(SitsOutComponent, true)
    else if (rest) rest.leftMs = restMs
    else body.addComponent(new SitsOutComponent(restMs))
  }

  private putBlink(body: Actor, { key, blinkMs }: Place): void {
    if (this.blinks.get(key) === blinkMs) return
    this.blinks.set(key, blinkMs)
    if (blinkMs === 0) {
      body.removeComponent(InvulnerableUntilComponent, true)
      return
    }
    const untilMs = combatSession(this.scene).nowMs + blinkMs
    const until = body.get(InvulnerableUntilComponent)
    if (until) until.untilMs = untilMs
    else body.addComponent(new InvulnerableUntilComponent(untilMs))
  }

  /** Whoever is watched may be gone; then it is the first who is still there, the leader's own before all others. */
  private watchSomebody(): void {
    const looking = SessionState.get(this.scene, LooksOnComponent)
    if (!looking) return
    const stays = heroOf(this.scene, looking.watches)
    if (stays?.isActive) return
    const next = heroesIn(this.scene).find((hero) => hero.isActive)
    looking.watches = next?.get(PlayerComponent)?.playerId ?? looking.watches
  }
}

/** Whether a body is there as the file of the map has it. */
function isPlain(body: Entity): boolean {
  return body.has(PlacementIdComponent) && !body.has(CompanionComponent)
}
