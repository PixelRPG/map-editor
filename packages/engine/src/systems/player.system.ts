import { looksOn } from '../services/looks-on.ts'
import { type Actor, Animation, type EventEmitter, type Scene, System, SystemType, vec, type World } from 'excalibur'
import {
  CameraFocusComponent,
  CollisionComponent,
  emptyPlayerRecord,
  GameSaveStateComponent,
  GroundEffectComponent,
  LOCAL_PLAYER_ID,
  MoveRouteComponent,
  PlayerActorComponent,
  PlayerComponent,
  PlayerSessionComponent,
  SpawnOverrideComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
} from '../components/index.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { CharacterAnimationRole, CharacterDefinition, EntityDefinition, Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { pickFacing, roleFromState } from '../utils/player-input.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { buildHero } from '../services/build-hero.ts'
import { takeCamera, giveCameraBack } from '../services/hero-camera.ts'
import { type HeroStart, heroStart } from '../services/hero-start.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { type SunkAnimation, sunkAnimation } from '../services/sunk-animation.ts'
import { holdInsideEdge } from '../services/tile-entry.ts'
import { isRoomFor, tilesInTheWay, tilesUnder } from '../services/foot-room.ts'
import { actionWord } from '../services/action-word.ts'
import { triggerAt } from '../services/trigger-at.ts'
import { wayRoundCorner } from '../services/round-corner.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import {
  actorSpawnPosition,
  actorTile,
  FOOT_COLLIDER_HEIGHT,
  type FootPoint,
  type TileCoord,
} from '../services/actor-tile.ts'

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
    const hero = buildHero(this.localPlayerId, this.start(scene), {
      mapResource: this.mapResource,
      character: this.playerCharacter,
      spriteSet: this.playerSpriteSet,
      library: this.entityLibrary,
      registry: this.componentRegistry,
    })
    scene.add(hero)
    // Through a door the run is already on; one that begins later comes by `beginRun`.
    if (isRuntimeModeActive(scene)) this.rememberStanding(hero)

    this.subscriptions.add(
      // A defeat interrupts whatever the camera was showing: the person has to
      // see their hero. Heard here and not in the combat system, because the
      // camera is this system's and hit points can end without combat.
      this.events.on(EngineEvent.ENTITY_DEFEATED, ({ entityId }) => {
        if (entityId === heroOf(scene, this.localPlayerId)?.id) SessionState.unset(scene, CameraFocusComponent)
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
    for (const hero of heroes) this.drive(hero, inRuntime, elapsedMs)
  }

  private start(scene: Scene): HeroStart {
    return heroStart(scene, this.mapResource, this.doorsHere)
  }

  // ─────────────────────────────────────────────── from editor to run and back

  /** Every hero goes to where a run begins. */
  private beginRun(scene: Scene, heroes: readonly Actor[]): void {
    const start = this.start(scene)
    // It was for this arrival; the next run begins on the spawn point.
    SessionState.unset(scene, SpawnOverrideComponent)
    for (const hero of heroes) this.arrive(hero, start)
  }

  private arrive(hero: Actor, { tileX, tileY, facing }: HeroStart): void {
    const pc = hero.get(PlayerActorComponent)
    if (!pc) return
    const tw = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const at = actorSpawnPosition(tileX, tileY, pc.footOffsetY, tw, th)
    hero.pos.x = at.x
    hero.pos.y = at.y
    pc.isInWall = true
    pc.arrivedAt = { x: at.x, y: at.y + pc.footOffsetY }
    pc.facing = facing ?? pc.facing
    const role: CharacterAnimationRole = `idle-${pc.facing}`
    const initialGraphic = pc.animationsByRole[role]
    if (initialGraphic) hero.graphics.use(initialGraphic)
    pc.currentRole = role
    pc.currentSunkPx = 0
    pc.lastTileX = tileX
    pc.lastTileY = tileY
    // A button already down as the run begins (the next map after a
    // teleport, Enter on a focused Play button) is not a press.
    pc.actionWasHeld = true
    this.rememberStanding(hero)
    // Here rather than at the spawn: a run that begins, a door and a
    // loaded save all come through, and before the first input is read.
    this.events.emit(EngineEvent.PLAYER_ARRIVED, { playerId: whose(hero), tileX, tileY })
  }

  private handCameraOver(scene: Scene, session: PlayerSessionComponent, inRuntime: boolean): void {
    if (inRuntime === session.cameraLocked) return
    const hero = heroOf(scene, this.localPlayerId)
    if (!hero) return
    if (inRuntime) takeCamera(scene, hero, this.mapResource, this.reducedMotion)
    else giveCameraBack(scene, hero, this.mapResource)
    session.cameraLocked = inRuntime
  }

  // ─────────────────────────────────────────────────────── one tick of a hero

  private drive(hero: Actor, inRuntime: boolean, elapsedMs: number): void {
    const pc = hero.get(PlayerActorComponent)
    if (!pc) return
    hero.graphics.isVisible = inRuntime
    if (!inRuntime) {
      hero.vel.x = 0
      hero.vel.y = 0
      return
    }
    this.holdOnMap(hero, pc)

    const input = hero.get(InputSourceComponent)
    if (!input) return
    // A move route is the only one that moves the actor it is on: it writes
    // velocity and facing, and only the matching picture is left to do here.
    const route = hero.get(MoveRouteComponent)
    if (route) this.showRole(hero, pc, route.walking)
    else this.handleInput(hero, pc, input, elapsedMs)
    this.emitTileChange(hero, pc)
    this.emitFacingChange(hero, pc)
    this.emitAction(hero, pc, input)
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
    const moving = dx !== 0 || dy !== 0

    const speed = pc.speedPxPerSec * (hero.get(GroundEffectComponent)?.speedFactor ?? 1)
    hero.vel.x = dx * speed
    hero.vel.y = dy * speed
    const heldAt = (dx === 0) !== (dy === 0) ? this.roundCorner(hero, pc, speed, elapsedMs / 1000) : NO_TILES
    this.emitBlocked(pc, heldAt)

    if (moving) pc.facing = pickFacing(dx, dy, pc.facing)
    this.showRole(hero, pc, moving)
  }

  /**
   * Who is held against a corner goes to the side, past it, and on from there.
   * Answers the tiles that hold them where there is no way round.
   */
  private roundCorner(hero: Actor, pc: PlayerActorComponent, speed: number, seconds: number): readonly TileCoord[] {
    const { pos, oldPos, vel } = hero
    // Walls let go of who touches little of them, and slopes lead on by themselves.
    const gone = (pos.x - oldPos.x) * Math.sign(vel.x) + (pos.y - oldPos.y) * Math.sign(vel.y)
    if (pc.isInWall || seconds <= 0 || gone > (speed * seconds) / 4) return NO_TILES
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
  private emitTileChange(hero: Actor, pc: PlayerActorComponent): void {
    const tw = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const { tileX, tileY } = actorTile(hero.pos.x, hero.pos.y, pc.footOffsetY, tw, th, this.feet)

    const { lastTileX: prevX, lastTileY: prevY } = pc
    if (prevX === null || prevY === null || prevX !== tileX || prevY !== tileY) {
      const previous = prevX !== null && prevY !== null ? { tileX: prevX, tileY: prevY } : null
      pc.lastTileX = tileX
      pc.lastTileY = tileY
      const playerId = whose(hero)
      this.rememberPosition(playerId, tileX, tileY, pc.facing)
      this.events.emit(EngineEvent.PLAYER_TILE_CHANGED, {
        playerId,
        tileX,
        tileY,
        previous,
        facing: pc.facing,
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

  /** Record the tile the hero is known to be on, and the way they face. */
  private rememberStanding(hero: Actor): void {
    const pc = hero.get(PlayerActorComponent)
    if (!pc || pc.lastTileX === null || pc.lastTileY === null) return
    this.rememberPosition(whose(hero), pc.lastTileX, pc.lastTileY, pc.facing)
  }

  /**
   * Write where a player stands into their half of the save record.
   *
   * Only when they arrive, enter another tile or turn, because that is the
   * resolution a save has: writing every frame would be the same record a
   * hundred times a second. Arriving is no tile change (nobody walked onto
   * the tile, so nothing there may go off), hence {@link rememberStanding}.
   */
  private rememberPosition(playerId: string, tileX: number, tileY: number, facing: Facing): void {
    const scene = this.scene
    if (!scene || looksOn(scene)) return
    const save = SessionState.get(scene, GameSaveStateComponent)
    if (!save) return
    const mapId = this.mapResource.mapData?.id ?? null
    const changed = save.commit((record) => {
      record.players[playerId] ??= emptyPlayerRecord()
      const mine = record.players[playerId]
      mine.mapId = mapId
      mine.tileX = tileX
      mine.tileY = tileY
      mine.facing = facing
    })
    // Workspace rule: Excalibur observes no fields, so a write to a
    // session-singleton component is followed by an explicit notify.
    if (changed) SessionState.notifyMutation(scene, save)
  }
}

/** Who plays `hero`. */
function whose(hero: Actor): string {
  return hero.get(PlayerComponent)?.playerId ?? LOCAL_PLAYER_ID
}
