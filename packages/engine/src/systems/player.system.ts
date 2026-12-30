import { type Actor, Animation, type EventEmitter, type Scene, System, SystemType, vec, type World } from 'excalibur'
import {
  CameraFocusComponent,
  CollisionComponent,
  GroundEffectComponent,
  LedBodyComponent,
  LOCAL_PLAYER_ID,
  MoveRouteComponent,
  PlayerActorComponent,
  PlayerSessionComponent,
  SpawnOverrideComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
} from '../components/index.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { CharacterAnimationRole, CharacterDefinition, EntityDefinition } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { pickFacing, roleFromState } from '../utils/player-input.ts'
import { GroupStepComponent } from '../components/group-step.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { buildHero } from '../services/build-hero.ts'
import { takeCamera, giveCameraBack } from '../services/hero-camera.ts'
import { arriveAt, rememberStanding, whose } from '../services/hero-arrival.ts'
import { placesWithFirst } from '../services/hero-places.ts'
import { type HeroStart, heroStart } from '../services/hero-start.ts'
import { holdInPicture } from '../services/group-edge.ts'
import { hasHeroInRun, heroesIn, heroOf, isHeroOf, sitsOut } from '../services/heroes.ts'
import { type SunkAnimation, sunkAnimation } from '../services/sunk-animation.ts'
import { holdInsideEdge } from '../services/tile-entry.ts'
import { isRoomFor, tilesInTheWay, tilesUnder } from '../services/foot-room.ts'
import { actionWord } from '../services/action-word.ts'
import { triggerAt } from '../services/trigger-at.ts'
import { wayRoundCorner } from '../services/round-corner.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { actorTile, FOOT_COLLIDER_HEIGHT, type FootPoint, type TileCoord } from '../services/actor-tile.ts'
import { looksOn } from '../services/looks-on.ts'
import { whoseEyes } from '../services/whose-eyes.ts'

/** For the many ticks in which nothing holds anybody. */
const NO_TILES: readonly TileCoord[] = []

/**
 * Puts the hero of the player at this device on the map, and drives every hero there is.
 *
 * - **`onInitialize` (one-shot)** — where they begin (`services/hero-start.ts`)
 *   and what they are made of (`services/build-hero.ts`). They start
 *   hidden (editor mode).
 *
 * - **`onUpdate` per tick** — the edge between editor and run (every hero goes to
 *   where a run begins, the camera to the hero of this device,
 *   `services/hero-camera.ts`), then for each hero:
 *   - visibility (visible only in runtime)
 *   - input (runtime only — what their {@link InputSourceComponent} says, as velocity + facing)
 *   - animation (role swap when facing or motion state changes)
 *   - tile-change emission (engine event for trigger / walk-on-tile
 *     systems)
 *   - action-button (edge-triggered Space/Enter press)
 *
 * - **Mode transitions** are continuous: a hero's position
 *   persists between Pause → Play → Pause so re-entering runtime
 *   feels seamless.
 *
 * What is remembered of a hero from one tick to the next is on their
 * {@link PlayerActorComponent}, never here.
 */
export class PlayerSystem extends System {
  public readonly systemType = SystemType.Update
  /** Shows and moves the heroes; their place is written down only where the run is led. */
  public readonly kind = 'shows'

  private scene: Scene | null = null
  private readonly feet: TileCoord = { tileX: 0, tileY: 0 }
  /** Scratch and measure of {@link holdOnMap}, so it allocates nothing. */
  private readonly footFrom: FootPoint = { x: 0, y: 0 }
  private readonly footTo: FootPoint = { x: 0, y: 0 }
  private readonly footHalf: FootPoint = { x: 0, y: FOOT_COLLIDER_HEIGHT / 2 }
  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly playerCharacter?: CharacterDefinition,
    private readonly playerSpriteSet?: SpriteSetResource,
    private readonly entityLibrary: readonly EntityDefinition[] = [],
    private readonly componentRegistry?: ComponentSpecRegistry,
    /**
     * Whose hero this system brings and the camera follows; the key of their half of the
     * save record, `players[localPlayerId]`. See `docs/concepts/save-record.md`.
     */
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
    /** Whether the person wants no animation; an eased camera move is then a jump. */
    private readonly reducedMotion: () => boolean = () => false,
    /** Where one comes in through a door, the likeliest first (`waysInto`). */
    private readonly doorsHere: () => readonly TileCoord[] = () => [],
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    // Excalibur calls `onInitialize` exactly once per system lifetime
    // (fresh MapScene + fresh PlayerSystem per `Engine.loadMap`), so
    // the spawn pass runs implicitly once with no guard flag needed.
    SessionState.set(scene, new PlayerSessionComponent())
    // Where the run is only shown, whoever hears the leader brings everybody.
    // On a map beside the one they are on, `SeatedHeroesSystem` brings who comes in.
    if (!looksOn(scene) && !hasHeroInRun(scene, this.localPlayerId)) this.bringHero(scene, this.localPlayerId)

    this.subscriptions.add(
      // A defeat interrupts whatever the camera was showing: the person has to
      // see their hero. Heard here and not in the combat system, because the
      // camera is this system's and hit points can end without combat.
      this.events.on(EngineEvent.ENTITY_DEFEATED, ({ who }) => {
        if ('playerId' in who && who.playerId === whoseEyes(scene, this.localPlayerId))
          SessionState.unset(scene, CameraFocusComponent)
      }),
      // A hero whose walk is skipped still enters every tile of it, and the save knows how they turned.
      this.events.on(EngineEvent.FRAME_SKIPPED, () => {
        for (const hero of heroesIn(scene)) {
          const pc = hero.get(PlayerActorComponent)
          if (!pc) continue
          this.emitTileChange(hero, pc)
          this.emitFacingChange(hero, pc)
        }
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    const session = scene && SessionState.get(scene, PlayerSessionComponent)
    if (!scene || !session) return

    const inRuntime = isRuntimeModeActive(scene)
    const heroes = heroesIn(scene)
    for (const hero of heroes) this.lookForRoom(hero)
    if (inRuntime && !session.wasInRuntime) this.beginRun(scene, heroes)
    session.wasInRuntime = inRuntime
    this.handCameraOver(scene, session, inRuntime)
    if (inRuntime) this.holdAll(scene, heroes)
    for (const hero of heroes) this.drive(hero, inRuntime, elapsedMs)
  }

  private bringHero(scene: Scene, playerId: string): void {
    const hero = buildHero(playerId, this.start(scene), {
      mapResource: this.mapResource,
      character: this.playerCharacter,
      spriteSet: this.playerSpriteSet,
      library: this.entityLibrary,
      registry: this.componentRegistry,
    })
    scene.add(hero)
    // Through a door the run is already on; one that begins later comes by `beginRun`.
    if (isRuntimeModeActive(scene)) this.rememberStanding(hero)
  }

  private start(scene: Scene): HeroStart {
    return heroStart(scene, this.mapResource, this.doorsHere)
  }

  // ─────────────────────────────────────────────── from editor to run and back

  /**
   * The first hero goes to where a run begins, the others where they were when it was saved, or beside them.
   * On a map the first player is not on, whoever came in first is the first there.
   */
  private beginRun(scene: Scene, heroes: readonly Actor[]): void {
    const start = this.start(scene)
    const saved = SessionState.get(scene, SpawnOverrideComponent)?.others
    // It was for this arrival; the next run begins on the spawn point.
    SessionState.unset(scene, SpawnOverrideComponent)
    const { mapResource, events } = this
    // Where the leader has somebody is not for us to say.
    const own = looksOn(scene) ? [] : heroes
    const first = own.find((hero) => isHeroOf(hero, this.localPlayerId)) ?? own[0]
    const others = own.filter((hero) => hero !== first)
    const places = placesWithFirst(scene, mapResource, start, others.map(whose), saved)
    // The first hero comes last: whoever goes along with them looks for room between the others.
    for (const [i, hero] of others.entries()) arriveAt({ scene, mapResource, events }, hero, places[i])
    if (first) arriveAt({ scene, mapResource, events }, first, start)
  }

  private rememberStanding(hero: Actor): void {
    if (this.scene) rememberStanding({ scene: this.scene, mapResource: this.mapResource }, hero)
  }

  private handCameraOver(scene: Scene, session: PlayerSessionComponent, inRuntime: boolean): void {
    if (!inRuntime && !session.films) return
    const hero = heroOf(scene, whoseEyes(scene, this.localPlayerId))
    if (!hero || (inRuntime && session.films === hero)) return
    if (inRuntime) {
      // From one hero to the next: the camera follows whoever took it last.
      if (session.films) scene.camera.clearAllStrategies()
      takeCamera(scene, hero, this.mapResource, this.reducedMotion)
    } else giveCameraBack(scene, hero, this.mapResource)
    session.films = inRuntime ? hero : null
  }

  // ─────────────────────────────────────────────────────── one tick of a hero

  private drive(hero: Actor, inRuntime: boolean, elapsedMs: number): void {
    const pc = hero.get(PlayerActorComponent)
    if (!pc) return
    hero.graphics.isVisible = inRuntime && !sitsOut(hero)
    if (!inRuntime) {
      hero.vel.x = 0
      hero.vel.y = 0
      return
    }
    // Where the leader has them: nothing here moves such a hero.
    const led = hero.get(LedBodyComponent)
    if (led) {
      this.showRole(hero, pc, led.walks)
      this.emitTileChange(hero, pc)
      this.emitFacingChange(hero, pc)
      return
    }
    const input = hero.get(InputSourceComponent)
    if (!input) return
    // A move route is the only one that moves the actor it is on: it writes
    // velocity and facing, and only the matching picture is left to do here.
    const route = hero.get(MoveRouteComponent)
    // Where they are now is from the last frame, and so is this picture.
    const isPushed = !route && !pc.currentRole.startsWith('walk-')
    if (route) this.showRole(hero, pc, route.walking)
    else this.handleInput(hero, pc, input, elapsedMs)
    this.emitTileChange(hero, pc, isPushed)
    this.emitFacingChange(hero, pc)
    this.emitAction(hero, pc, input)
  }

  /**
   * The edges of a run: that of the map, and for several who play on one screen
   * that of the picture they share. Whatever moved a hero over them in the last
   * frame is taken back here, so it is never drawn.
   */
  private holdAll(scene: Scene, heroes: readonly Actor[]): void {
    for (const hero of heroes) {
      const pc = hero.get(PlayerActorComponent)
      // Where the leader has somebody is not for us to say.
      if (pc && !hero.has(LedBodyComponent)) this.holdOnMap(hero, pc)
    }
    holdInPicture(scene, this.mapResource)
  }

  /**
   * Take back what the last frame moved the hero over the edge of the map,
   * whether they walked or were thrown. Walls have colliders for that; the
   * edge has none, because a hero who stands beside the map has to get in.
   */
  private holdOnMap(hero: Actor, pc: PlayerActorComponent): void {
    const { pos, oldPos } = hero
    this.footFrom.x = oldPos.x
    this.footFrom.y = oldPos.y + pc.footOffsetY
    this.footTo.x = pos.x
    this.footTo.y = pos.y + pc.footOffsetY
    this.footHalf.x = pc.footHalfX
    holdInsideEdge(this.mapResource, this.footFrom, this.footTo, this.footHalf)
    if (this.footTo.x !== pos.x) pos.x = this.footTo.x
    if (this.footTo.y !== pos.y + pc.footOffsetY) pos.y = this.footTo.y - pc.footOffsetY
  }

  /**
   * Whether the hero still stands in what they arrived in. Asked a frame after
   * the arrival, for only then the walls around that place are built, and about
   * the place itself: whoever walks on at once must not get into a wall beside it.
   */
  private lookForRoom(hero: Actor): void {
    const pc = hero.get(PlayerActorComponent)
    if (!pc?.isInWall) return
    const { x, y } = pc.arrivedAt ?? { x: hero.pos.x, y: hero.pos.y + pc.footOffsetY }
    pc.arrivedAt = null
    pc.isInWall = !isRoomFor(this.mapResource, { x, y, halfX: pc.footHalfX, halfY: this.footHalf.y })
  }

  /**
   * Read input, write velocity, swap animation role on facing /
   * motion-state change.
   */
  private handleInput(hero: Actor, pc: PlayerActorComponent, input: InputSourceComponent, elapsedMs: number): void {
    const dx = input.moveX
    const dy = input.moveY

    const speed = pc.speedPxPerSec * (hero.get(GroundEffectComponent)?.speedFactor ?? 1)
    hero.vel.x = dx * speed
    hero.vel.y = dy * speed
    const heldAt = (dx === 0) !== (dy === 0) ? this.roundCorner(hero, pc, speed, elapsedMs / 1000) : NO_TILES
    this.emitBlocked(pc, heldAt)

    const { x, y } = input.heading ?? { x: dx, y: dy }
    const walks = x !== 0 || y !== 0
    if (walks) pc.facing = pickFacing(x, y, pc.facing)
    this.showRole(hero, pc, walks)
  }

  /**
   * Who is held against a corner goes to the side, past it, and on from there.
   * Answers the tiles that hold them where there is no way round.
   */
  private roundCorner(hero: Actor, pc: PlayerActorComponent, speed: number, seconds: number): readonly TileCoord[] {
    const { pos, oldPos, vel } = hero
    // Walls let go of who touches little of them, and slopes lead on by themselves.
    const gone = (pos.x - oldPos.x) * Math.sign(vel.x) + (pos.y - oldPos.y) * Math.sign(vel.y)
    // Nor is there a way round the edge of the picture.
    if (pc.isInWall || hero.get(GroupStepComponent)?.isHeld) return NO_TILES
    if (seconds <= 0 || gone > (speed * seconds) / 4) return NO_TILES
    const heading = { x: Math.sign(vel.x), y: Math.sign(vel.y) }
    const feet = { x: pos.x, y: pos.y + pc.footOffsetY, halfX: pc.footHalfX, halfY: this.footHalf.y }
    const aside = wayRoundCorner(feet, heading, (box) => isRoomFor(this.mapResource, box))
    const ahead = { ...feet, x: feet.x + heading.x, y: feet.y + heading.y }
    if (aside === 0 || this.isMeantOn(tilesUnder(this.mapResource, ahead)))
      return tilesInTheWay(this.mapResource, ahead)
    const pace = Math.sign(aside) * Math.min(speed, Math.abs(aside) / seconds)
    vel.x = heading.x ? 0 : pace
    vel.y = heading.x ? pace : 0
    return NO_TILES
  }

  /** Emit `WAY_BLOCKED` when the hero comes to be held against other tiles than before. */
  private emitBlocked(pc: PlayerActorComponent, tiles: readonly TileCoord[]): void {
    if (tiles.length === 0) {
      pc.heldAt = null
      return
    }
    const heldAt = tiles.map(({ tileX, tileY }) => `${tileX},${tileY}`).join(' ')
    if (heldAt === pc.heldAt) return
    pc.heldAt = heldAt
    this.events.emit(EngineEvent.WAY_BLOCKED, { mapId: this.mapResource.mapData.id, tiles })
  }

  /** Whether something that answers the action button or has hit points stands there: whoever walks into it means it. */
  private isMeantOn(tiles: readonly TileCoord[]): boolean {
    const things = this.scene?.world.queryManager.createQuery([CollisionComponent, TileTransformComponent]).entities
    return (things ?? []).some((thing) =>
      tiles.some(({ tileX, tileY }) => {
        const at = thing.get(TileTransformComponent)
        if (at?.tileX !== tileX || at.tileY !== tileY) return false
        return (
          thing.has(StatsRuntimeComponent) || (triggerAt(thing, tileX, tileY, 'action-button') && actionWord(thing))
        )
      }),
    )
  }

  /**
   * Show the walk or idle picture for the way the hero faces, as deep in
   * the ground as it stands. Only swaps when either *changes*, so the
   * Animation's frame cursor is not restarted every tick.
   */
  private showRole(hero: Actor, pc: PlayerActorComponent, moving: boolean): void {
    const role = roleFromState(pc.facing, moving)
    const sunkPx = hero.get(GroundEffectComponent)?.sunkPx ?? 0
    if (role === pc.currentRole && sunkPx === pc.currentSunkPx) return
    const whole = pc.animationsByRole[role]
    if (!whole) return
    const { animation, cutPx } = sunkPx > 0 ? this.sunkPicture(pc, role, whole, sunkPx) : { animation: whole, cutPx: 0 }

    // The same step goes on across the waterline.
    const shown = hero.graphics.current
    if (role === pc.currentRole && shown instanceof Animation) {
      animation.goToFrame(shown.currentFrameIndex, shown.currentFrameTimeLeft)
    }
    // A picture hangs by its middle: half the cut higher, its upper edge stays where it was.
    hero.graphics.use(animation, { offset: vec(0, -cutPx / 2) })
    pc.currentRole = role
    pc.currentSunkPx = sunkPx
  }

  /** `whole` cut for `sunkPx`, made once per picture and depth. */
  private sunkPicture(
    pc: PlayerActorComponent,
    role: CharacterAnimationRole,
    whole: Animation,
    sunkPx: number,
  ): SunkAnimation {
    if (pc.sunkPictures?.sunkPx !== sunkPx) pc.sunkPictures = { sunkPx, byRole: {} }
    const pictures = pc.sunkPictures.byRole
    pictures[role] ??= sunkAnimation(whole, sunkPx)
    return pictures[role]
  }

  /**
   * Emit `PLAYER_TILE_CHANGED` when the feet have crossed into another
   * tile. `TriggerSystem` and `WalkOnTileSystem` turn it into walk-onto /
   * walk-off game events.
   */
  private emitTileChange(hero: Actor, pc: PlayerActorComponent, isPushed = false): void {
    const tw = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const { tileX, tileY } = actorTile(hero.pos.x, hero.pos.y, pc.footOffsetY, tw, th, this.feet)

    const { lastTileX: prevX, lastTileY: prevY } = pc
    if (prevX === null || prevY === null || prevX !== tileX || prevY !== tileY) {
      const previous = prevX !== null && prevY !== null ? { tileX: prevX, tileY: prevY } : null
      pc.lastTileX = tileX
      pc.lastTileY = tileY
      const playerId = whose(hero)
      this.rememberStanding(hero)
      this.events.emit(EngineEvent.PLAYER_TILE_CHANGED, {
        playerId,
        tileX,
        tileY,
        previous,
        facing: pc.facing,
        ...(isPushed && { isPushed }),
      })
    }
  }

  /** Emit `PLAYER_FACING_CHANGED` when the hero turned, which it also does where it cannot walk. */
  private emitFacingChange(hero: Actor, pc: PlayerActorComponent): void {
    if (pc.facing === pc.lastFacing) return
    pc.lastFacing = pc.facing
    this.rememberStanding(hero)
    this.events.emit(EngineEvent.PLAYER_FACING_CHANGED, { playerId: whose(hero), facing: pc.facing })
  }

  /** Emit `PLAYER_ACTION_PRESSED` once per press of Space/Enter; `TriggerSystem` fires what the hero faces. */
  private emitAction(hero: Actor, pc: PlayerActorComponent, input: InputSourceComponent): void {
    const { lastTileX: tileX, lastTileY: tileY } = pc
    if (tileX !== null && tileY !== null && input.actionHeld && !pc.actionWasHeld) {
      this.events.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
        playerId: whose(hero),
        tileX,
        tileY,
        facing: pc.facing,
      })
    }
    // A locked run masks `actionHeld`, but the button is still down:
    // `actionDown` comes through the lock, so the press that closed a box
    // cannot read as a new one once the lock lifts.
    pc.actionWasHeld = input.actionHeld || input.actionDown
  }
}
