import {
  Actor,
  Animation,
  CollisionType,
  type Entity,
  type EventEmitter,
  Logger,
  type Scene,
  Colliders,
  System,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import {
  CameraFocusComponent,
  CollisionComponent,
  emptyPlayerRecord,
  EntityStatesComponent,
  GameSaveStateComponent,
  GroundEffectComponent,
  LOCAL_PLAYER_ID,
  MoveRouteComponent,
  PlayerActorComponent,
  PlayerComponent,
  PlayerSessionComponent,
  SpawnOverrideComponent,
  SpawnPointComponent,
  StatsRuntimeComponent,
  MovementComponent,
  TileTransformComponent,
} from '../components/index.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { opensTheWay } from '../entity/opens-the-way.ts'
import { HomeTileComponent } from '../components/home-tile.component.ts'
import { SightComponent } from '../components/sight.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlaneTileMap } from '../resource/plane-tile-map.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { buildPlaceholderAnimations } from '../runtime/placeholder-character.ts'
import { type PlayCameraMap, PlayCameraStrategy } from '../runtime/play-camera.strategy.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { CharacterAnimationRole, CharacterDefinition, EntityDefinition, Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { buildCharacterAnimations } from '../utils/character.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { clampCameraFocus, type MapArea } from '../utils/play-camera.ts'
import { pickFacing, roleFromState } from '../utils/player-input.ts'
import { applyActorDepth } from '../services/actor-depth.ts'
import { depthMap } from '../services/tile-cover.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { type PlayView, readPlayView } from '../services/play-camera.ts'
import { scenePicture } from '../services/scene-ui.ts'
import { type SunkAnimation, sunkAnimation } from '../services/sunk-animation.ts'
import { holdInsideEdge, isTileOpen } from '../services/tile-entry.ts'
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
  footOffsetY,
  type TileCoord,
} from '../services/actor-tile.ts'
import { findPlayerSpawn } from '../services/player-spawn.ts'
import { startTile } from '../services/start-tile.ts'
import { boundsOf, mapPixelRect } from '../services/map-bounds.ts'

const DEFAULT_FACING: Facing = 'down'
const DEFAULT_SPEED_TILES_PER_SEC = 6
const FOOT_COLLIDER_MAX_WIDTH = 12

/**
 * Spawns and drives the player Actor.
 *
 * Deliberately consolidated (spawn + input + animation + camera) —
 * the player is the only entity needing this stack and per-NPC
 * separation can be extracted later when NPCs need shared logic.
 * For now, splitting earlier would mean three thin systems that
 * always run together.
 *
 * Lifecycle:
 *
 * - **`onInitialize` (one-shot)** — locate the spawn tile (override →
 *   spawn-point → {@link startTile}), build the Actor at that
 *   position with a foot-sized collider + `CollisionType.Active`,
 *   attach `PlayerComponent` + `PlayerActorComponent`. The actor
 *   starts hidden (editor mode).
 *
 * - **`onUpdate` per tick** — split into phases:
 *   - mode-transition handler (re-spawn on editor → runtime, camera
 *     lock / release)
 *   - visibility (actor visible only in runtime)
 *   - input (runtime only — read keyboard, write velocity + facing)
 *   - animation (role swap when facing or motion state changes)
 *   - tile-change emission (engine event for trigger / walk-on-tile
 *     systems)
 *   - action-button (edge-triggered Space/Enter press)
 *
 * - **Mode transitions** are continuous: the actor's position
 *   persists between Pause → Play → Pause so re-entering runtime
 *   feels seamless.
 */
export class PlayerSystem extends System {
  public readonly systemType = SystemType.Update

  private logger = Logger.getInstance()
  /** Cached scene + spawned player actor + component refs — populated in `onInitialize` and read each tick. */
  private scene: Scene | null = null
  private player: Actor | null = null
  private playerComponent: PlayerActorComponent | null = null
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
     * Whose half of the save record this scene's hero writes to —
     * `players[localPlayerId]`. One scene drives one person; a second
     * person's position arrives through the session, not through this
     * system. See `docs/concepts/save-record.md`.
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
    void world
    // Excalibur calls `onInitialize` exactly once per system lifetime
    // (fresh MapScene + fresh PlayerSystem per `Engine.loadMap`), so
    // the spawn pass runs implicitly once with no guard flag needed.
    SessionState.set(scene, new PlayerSessionComponent())
    this.spawnPlayer(scene)
    // Through a door the run is already on; one that begins later comes by `handleModeTransition`.
    if (isRuntimeModeActive(scene)) this.rememberStanding()

    // A defeat interrupts whatever the camera was showing: the person has to
    // see their hero. Heard here and not in the combat system, because the
    // camera is this system's and hit points can end without combat.
    this.subscriptions.add(
      this.events.on(EngineEvent.ENTITY_DEFEATED, ({ entityId }) => {
        if (entityId === this.player?.id) SessionState.unset(scene, CameraFocusComponent)
      }),
      // A hero whose walk is skipped still enters every tile of it, and the save knows how they turned.
      this.events.on(EngineEvent.FRAME_SKIPPED, () => {
        const session = SessionState.get(scene, PlayerSessionComponent)
        if (this.player && this.playerComponent && session) {
          this.emitTileChange(this.player, this.playerComponent, session)
          this.emitFacingChange(this.playerComponent, session)
        }
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    const player = this.player
    const pc = this.playerComponent
    if (!scene || !player || !pc) return

    const session = SessionState.get(scene, PlayerSessionComponent)
    if (!session) return

    const inRuntime = isRuntimeModeActive(scene)

    this.lookForRoom(player, pc)
    this.handleModeTransition(scene, player, pc, session, inRuntime)
    player.graphics.isVisible = inRuntime

    if (!inRuntime) {
      player.vel.x = 0
      player.vel.y = 0
      return
    }

    this.holdOnMap(player, pc)

    // Transport-ready rule 3: input arrives as DATA on the session
    // singleton (written by InputSystem from the local keyboard today;
    // by network/replay/AI sources tomorrow) — never read directly
    // from a device here.
    const input = SessionState.get(scene, InputSourceComponent)
    if (!input) return

    // A move route is the only one that moves the actor it is on: it writes
    // velocity and facing, and only the matching picture is left to do here.
    const route = player.get(MoveRouteComponent)
    if (route) this.showRole(player, pc, route.walking)
    else this.handleInput(player, pc, input, elapsedMs)
    this.emitTileChange(player, pc, session)
    this.emitFacingChange(pc, session)
    this.emitAction(pc, session, input)
  }

  // ─────────────────────────────────────────────────────────── spawn

  private spawnPlayer(scene: Scene): void {
    const tile = this.resolveSpawnTile(scene)
    const tw = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const initialFacing: Facing = tile.facing ?? DEFAULT_FACING

    const resolved = this.resolveCharacterAnimations()
    const actorWidth = resolved.spriteWidth ?? tw
    const actorHeight = resolved.spriteHeight ?? th
    const speedPxPerSec = (this.playerCharacter?.speedTilesPerSec ?? DEFAULT_SPEED_TILES_PER_SEC) * tw
    const initialRole: CharacterAnimationRole = `idle-${initialFacing}`

    const foot = footOffsetY(actorHeight)
    const at = actorSpawnPosition(tile.tileX, tile.tileY, foot, tw, th)
    const actor = new Actor({
      name: 'player',
      x: at.x,
      y: at.y,
      width: actorWidth,
      height: actorHeight,
      // `Active` actors get pushed back by static tilemap colliders
      // (the ones flagged `tile.solid = true`). Default `Passive`
      // would walk through walls.
      collisionType: CollisionType.Active,
    })

    // Foot-sized collider so the sprite-set's `head` half of a
    // 16×32 sprite doesn't bump tiles directly above the player's
    // standing tile. Anchor stays centered (so spawn math is
    // unchanged); the offset pushes the collider down to where the
    // feet are.
    const footWidth = Math.min(FOOT_COLLIDER_MAX_WIDTH, actorWidth - 2)
    this.footHalf.x = footWidth / 2
    actor.collider.use(Colliders.Box(footWidth, FOOT_COLLIDER_HEIGHT, vec(0.5, 0.5), vec(0, foot)))

    actor.addComponent(new PlayerComponent())
    const pc = new PlayerActorComponent(resolved.animations, initialFacing, speedPxPerSec, initialRole, foot)
    actor.addComponent(pc)
    const initialGraphic = resolved.animations[initialRole]
    if (initialGraphic) actor.graphics.use(initialGraphic)
    actor.graphics.isVisible = false
    this.attachDefinitionComponents(actor, tile.tileX, tile.tileY, tw, th)
    // MovementComponent is what DepthSortSystem looks for; the speed is
    // read from the view model, so this one is only the marker.
    actor.addComponent(new MovementComponent(speedPxPerSec / tw))
    // The foot is the bottom of the sprite, not of the 8 px foot collider
    // that replaced the actor's box above.
    applyActorDepth(actor, 'hero', depthMap(this.mapResource), 0, actorHeight / 2)

    actor.on('precollision', ({ other, contact }) => {
      if (pc.isInWall && other.owner instanceof PlaneTileMap) contact.cancel()
    })
    scene.add(actor)

    this.player = actor
    this.playerComponent = pc
    const session = SessionState.get(scene, PlayerSessionComponent)
    if (session) {
      session.lastTileX = tile.tileX
      session.lastTileY = tile.tileY
    }
  }

  /**
   * Give the hero the rest of its own definition.
   *
   * The player is persisted as an ordinary `EntityDefinition` in
   * `entityLibrary`, but this system is handed the flat
   * {@link CharacterDefinition} view model, which carries only a look and
   * a speed. Everything else the author put on the hero — a stat block, a
   * weapon, a hurtbox — would otherwise be silently dropped, and a
   * project could set the hero's Max HP to 10 with nothing reading it.
   *
   * Built through the **effective** registry, so a component whose game
   * system is switched off stays dormant on the hero exactly as it does
   * on a placement: one rule, not two. `visual` and `movement` are
   * skipped because the view model already supplied both and the actor
   * is built from them.
   */
  private attachDefinitionComponents(
    actor: Actor,
    tileX: number,
    tileY: number,
    tileWidth: number,
    tileHeight: number,
  ): void {
    const registry = this.componentRegistry
    const definition = this.playerCharacter
      ? this.entityLibrary.find((candidate) => candidate.id === this.playerCharacter?.id)
      : undefined
    if (!registry || !definition) return

    const ctx = { placementId: definition.id, tileX, tileY, tileWidth, tileHeight }
    for (const data of definition.components) {
      if (data.type === 'visual' || data.type === 'movement') continue
      const spec = registry[data.type]
      if (!spec) continue // dormant (system off) or unknown — same skip the spawn pipeline makes
      const built = spec.build(data, ctx)
      if (!built) continue
      for (const component of Array.isArray(built) ? built : [built]) actor.addComponent(component)
    }
  }

  /**
   * Spawn-tile resolution: override → spawn-point → where one comes in
   * through a door → the free tile nearest to the middle ({@link startTile}).
   */
  private resolveSpawnTile(scene: Scene): { tileX: number; tileY: number; facing?: Facing } {
    const override = SessionState.get(scene, SpawnOverrideComponent)
    if (override && (!override.onlyIfOpen || this.isOpen(scene, override) || this.isInGate(scene, override))) {
      return { tileX: override.tileX, tileY: override.tileY, facing: override.facing }
    }
    const playerSpawn = findPlayerSpawn(scene.world)
    if (playerSpawn) {
      const t = playerSpawn.get(TileTransformComponent)
      const s = playerSpawn.get(SpawnPointComponent)
      return { tileX: t?.tileX ?? 0, tileY: t?.tileY ?? 0, facing: s?.facing }
    }
    if (!this.mapResource.mapData) this.logger.warn('[PlayerSystem] no spawn point and no map — defaulting to (0, 0)')
    const door = this.doorsHere().find((arrival) => this.isOpen(scene, arrival))
    if (door) return { tileX: door.tileX, tileY: door.tileY }
    // Where things were placed: somebody may have walked by the time a run begins again.
    const placed = scene.world.queryManager.createQuery([TileTransformComponent]).entities.map((entity) => {
      const at = entity.get(HomeTileComponent) ?? entity.get(TileTransformComponent)
      return { tileX: at?.tileX ?? 0, tileY: at?.tileY ?? 0, sight: entity.get(SightComponent)?.tiles ?? 0 }
    })
    const taken = new Set(placed.map(({ tileX, tileY }) => `${tileX},${tileY}`))
    const enemies = placed.filter(({ sight }) => sight > 0)
    return startTile(
      this.mapResource,
      ({ tileX, tileY }) => taken.has(`${tileX},${tileY}`),
      ({ tileX, tileY }) => enemies.some((it) => Math.hypot(it.tileX - tileX, it.tileY - tileY) <= it.sight),
    )
  }

  /** Neither a wall nor taken by a thing that blocks. Its tile turns solid with the first frame of a run only. */
  private isOpen(scene: Scene, { tileX, tileY }: TileCoord): boolean {
    if (!isTileOpen(this.mapResource, tileX, tileY, true)) return false
    return this.blockersOn(scene, { tileX, tileY }).length === 0
  }

  /** Whether nothing but a gate is in the way there: `StateSystem` opens it for whoever stands in it. */
  private isInGate(scene: Scene, tile: TileCoord): boolean {
    const blockers = this.blockersOn(scene, tile)
    return (
      blockers.length > 0 &&
      blockers.every((entity) => {
        const states = entity.get(EntityStatesComponent)
        return !!states && opensTheWay(states.baseComponents, states.states)
      })
    )
  }

  private blockersOn(scene: Scene, { tileX, tileY }: TileCoord): Entity[] {
    return scene.world.queryManager
      .createQuery([CollisionComponent, TileTransformComponent])
      .entities.filter((entity) => {
        const at = entity.get(TileTransformComponent)
        return at?.tileX === tileX && at.tileY === tileY
      })
  }

  /**
   * Resolve the player's animation map. Prefers the configured
   * character; falls back to the procedural placeholder if no
   * character is bound or its sprite-set isn't loaded.
   */
  private resolveCharacterAnimations(): {
    animations: Partial<Record<CharacterAnimationRole, Animation>>
    spriteWidth?: number
    spriteHeight?: number
  } {
    const character = this.playerCharacter
    if (!character) return { animations: buildPlaceholderAnimations() }

    // Sprite-set priority: explicit `playerSpriteSet` first (engine
    // injects this for characters whose sprite-set lives on the
    // project but not on the active map — e.g. the bundled
    // scientist), then map-level lookup.
    const spriteSet = this.playerSpriteSet ?? this.mapResource.getSpriteSetResource(character.spriteSetId)
    const built = buildCharacterAnimations(character, spriteSet)
    if (!built) {
      this.logger.warn(
        `[PlayerSystem] character ${character.id} references unknown spriteSetId "${character.spriteSetId}" — placeholder`,
      )
      return { animations: buildPlaceholderAnimations() }
    }
    return built
  }

  // ────────────────────────────────────────────────────── tick phases

  /**
   * On editor → runtime: relocate the player to the current spawn
   * target and lock the camera. On runtime → editor: release the
   * camera.
   */
  private handleModeTransition(
    scene: Scene,
    player: Actor,
    pc: PlayerActorComponent,
    session: PlayerSessionComponent,
    inRuntime: boolean,
  ): void {
    if (inRuntime && !session.wasInRuntime) {
      const tile = this.resolveSpawnTile(scene)
      // It was for this arrival; the next run begins on the spawn point.
      SessionState.unset(scene, SpawnOverrideComponent)
      const tw = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
      const th = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
      const at = actorSpawnPosition(tile.tileX, tile.tileY, pc.footOffsetY, tw, th)
      player.pos.x = at.x
      player.pos.y = at.y
      pc.isInWall = true
      pc.arrivedAt = { x: at.x, y: at.y + pc.footOffsetY }
      pc.facing = tile.facing ?? pc.facing
      const role: CharacterAnimationRole = `idle-${pc.facing}`
      const initialGraphic = pc.animationsByRole[role]
      if (initialGraphic) player.graphics.use(initialGraphic)
      pc.currentRole = role
      pc.currentSunkPx = 0
      session.lastTileX = tile.tileX
      session.lastTileY = tile.tileY
      // A button already down as the run begins (the next map after a
      // teleport, Enter on a focused Play button) is not a press.
      session.actionWasHeld = true
      this.rememberStanding()
      // Here rather than at the spawn: a run that begins, a door and a
      // loaded save all come through, and before the first input is read.
      this.events.emit(EngineEvent.PLAYER_ARRIVED, { tileX: tile.tileX, tileY: tile.tileY })
    }
    session.wasInRuntime = inRuntime

    if (inRuntime && !session.cameraLocked) {
      this.lockCamera(scene, player)
      session.cameraLocked = true
    } else if (!inRuntime && session.cameraLocked) {
      this.releaseCamera(scene, player)
      session.cameraLocked = false
    }
  }

  /**
   * Hand the camera to the run: {@link PlayCameraStrategy} follows the
   * player and never shows the void around the map.
   *
   * The explicit `camera.pos` write is the other half: strategies only run
   * on the camera's next update, so without it the first frame of a run is
   * drawn wherever the editor happened to have scrolled to.
   */
  private lockCamera(scene: Scene, player: Actor): void {
    try {
      const map = this.filmedMap()
      scene.camera.addStrategy(new PlayCameraStrategy(player, scene, map, this.reducedMotion))
      const view = readPlayView(scene, scene.engine, { width: 0, height: 0, offsetX: 0, offsetY: 0 })
      this.showPlayer(scene, player, map.area, view)
    } catch (err) {
      this.logger.warn('[PlayerSystem] taking the camera failed:', err)
    }
  }

  /**
   * Give the camera back to the editor. Back on the map the run began on,
   * `CameraControlSystem` did it already. On any other it stays where the run left it, so
   * a run stopped in the middle of a scene first returns to the player —
   * nothing would bring it back afterwards. So does one in a fixed picture,
   * whose middle need not be the middle of the editor's view.
   */
  private releaseCamera(scene: Scene, player: Actor): void {
    scene.camera.clearAllStrategies()
    if (!SessionState.get(scene, CameraFocusComponent) && !scenePicture(scene)) return
    SessionState.unset(scene, CameraFocusComponent)
    const { drawWidth: width, drawHeight: height } = scene.engine
    this.showPlayer(scene, player, this.filmedMap().area, { width, height, offsetX: 0, offsetY: 0 })
  }

  /** Put the camera where the follow would have it, at once. */
  private showPlayer(scene: Scene, player: Actor, map: MapArea, view: PlayView): void {
    const focus = clampCameraFocus({ x: player.pos.x, y: player.pos.y }, map, view)
    scene.camera.pos = vec(focus.x + view.offsetX, focus.y + view.offsetY)
  }

  /**
   * Take back what the last frame moved the hero over the edge of the map,
   * whether they walked or were thrown. Walls have colliders for that; the
   * edge has none, because a hero who stands beside the map has to get in.
   */
  private holdOnMap(player: Actor, pc: PlayerActorComponent): void {
    const { pos, oldPos } = player
    this.footFrom.x = oldPos.x
    this.footFrom.y = oldPos.y + pc.footOffsetY
    this.footTo.x = pos.x
    this.footTo.y = pos.y + pc.footOffsetY
    holdInsideEdge(this.mapResource, this.footFrom, this.footTo, this.footHalf)
    if (this.footTo.x !== pos.x) pos.x = this.footTo.x
    if (this.footTo.y !== pos.y + pc.footOffsetY) pos.y = this.footTo.y - pc.footOffsetY
  }

  /**
   * Whether the hero still stands in what they arrived in. Asked a frame after
   * the arrival, for only then the walls around that place are built, and about
   * the place itself: whoever walks on at once must not get into a wall beside it.
   */
  private lookForRoom(player: Actor, pc: PlayerActorComponent): void {
    if (!pc.isInWall) return
    const { x, y } = pc.arrivedAt ?? { x: player.pos.x, y: player.pos.y + pc.footOffsetY }
    pc.arrivedAt = null
    pc.isInWall = !isRoomFor(this.mapResource, { x, y, halfX: this.footHalf.x, halfY: this.footHalf.y })
  }

  /** This scene's map the way the run camera needs it; without map data nothing is clamped. */
  private filmedMap(): PlayCameraMap {
    const map = this.mapResource.mapData
    const width = map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const height = map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    return {
      id: map?.id ?? '',
      area: map ? mapPixelRect({ ...boundsOf(map), tileWidth: width, tileHeight: height }) : { width: 0, height: 0 },
      tile: { width, height },
    }
  }

  /**
   * Read input, write velocity, swap animation role on facing /
   * motion-state change.
   */
  private handleInput(player: Actor, pc: PlayerActorComponent, input: InputSourceComponent, elapsedMs: number): void {
    const dx = input.moveX
    const dy = input.moveY
    const moving = dx !== 0 || dy !== 0

    const speed = pc.speedPxPerSec * (player.get(GroundEffectComponent)?.speedFactor ?? 1)
    player.vel.x = dx * speed
    player.vel.y = dy * speed
    const heldAt = (dx === 0) !== (dy === 0) ? this.roundCorner(player, pc, speed, elapsedMs / 1000) : []
    this.emitBlocked(heldAt)

    if (moving) pc.facing = pickFacing(dx, dy, pc.facing)
    this.showRole(player, pc, moving)
  }

  /**
   * Who is held against a corner goes to the side, past it, and on from there.
   * Answers the tiles that hold them where there is no way round.
   */
  private roundCorner(player: Actor, pc: PlayerActorComponent, speed: number, seconds: number): readonly TileCoord[] {
    const { pos, oldPos, vel } = player
    const heading = { x: Math.sign(vel.x), y: Math.sign(vel.y) }
    // Walls let go of who touches little of them, and slopes lead on by themselves.
    const gone = (pos.x - oldPos.x) * heading.x + (pos.y - oldPos.y) * heading.y
    if (pc.isInWall || seconds <= 0 || gone > (speed * seconds) / 4) return []
    const feet = { x: pos.x, y: pos.y + pc.footOffsetY, halfX: this.footHalf.x, halfY: this.footHalf.y }
    const aside = wayRoundCorner(feet, heading, (box) => isRoomFor(this.mapResource, box))
    const ahead = { ...feet, x: feet.x + heading.x, y: feet.y + heading.y }
    if (aside === 0 || this.isMeantOn(tilesUnder(this.mapResource, ahead)))
      return tilesInTheWay(this.mapResource, ahead)
    const pace = Math.sign(aside) * Math.min(speed, Math.abs(aside) / seconds)
    vel.x = heading.x ? 0 : pace
    vel.y = heading.x ? pace : 0
    return []
  }

  /** Emit `WAY_BLOCKED` when the hero comes to be held against other tiles than before. */
  private emitBlocked(tiles: readonly TileCoord[]): void {
    const session = this.scene && SessionState.get(this.scene, PlayerSessionComponent)
    if (!session) return
    const heldAt = tiles.map(({ tileX, tileY }) => `${tileX},${tileY}`).join(' ') || null
    if (heldAt === session.heldAt) return
    session.heldAt = heldAt
    if (heldAt) this.events.emit(EngineEvent.WAY_BLOCKED, { mapId: this.mapResource.mapData.id, tiles })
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
  private showRole(player: Actor, pc: PlayerActorComponent, moving: boolean): void {
    const role = roleFromState(pc.facing, moving)
    const sunkPx = player.get(GroundEffectComponent)?.sunkPx ?? 0
    if (role === pc.currentRole && sunkPx === pc.currentSunkPx) return
    const whole = pc.animationsByRole[role]
    if (!whole) return
    const { animation, cutPx } = sunkPx > 0 ? this.sunkPicture(pc, role, whole, sunkPx) : { animation: whole, cutPx: 0 }

    // The same step goes on across the waterline.
    const shown = player.graphics.current
    if (role === pc.currentRole && shown instanceof Animation) {
      animation.goToFrame(shown.currentFrameIndex, shown.currentFrameTimeLeft)
    }
    // A picture hangs by its middle: half the cut higher, its upper edge stays where it was.
    player.graphics.use(animation, { offset: vec(0, -cutPx / 2) })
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
  private emitTileChange(player: Actor, pc: PlayerActorComponent, session: PlayerSessionComponent): void {
    const tw = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const { tileX, tileY } = actorTile(player.pos.x, player.pos.y, pc.footOffsetY, tw, th, this.feet)

    const prevX = session.lastTileX
    const prevY = session.lastTileY
    if (prevX === null || prevY === null || prevX !== tileX || prevY !== tileY) {
      const previous = prevX !== null && prevY !== null ? { tileX: prevX, tileY: prevY } : null
      session.lastTileX = tileX
      session.lastTileY = tileY
      this.rememberPosition(tileX, tileY, pc.facing)
      this.events.emit(EngineEvent.PLAYER_TILE_CHANGED, { tileX, tileY, previous, facing: pc.facing })
    }
  }

  /** Emit `PLAYER_FACING_CHANGED` when the hero turned, which it also does where it cannot walk. */
  private emitFacingChange(pc: PlayerActorComponent, session: PlayerSessionComponent): void {
    if (pc.facing === session.lastFacing) return
    session.lastFacing = pc.facing
    this.rememberStanding()
    this.events.emit(EngineEvent.PLAYER_FACING_CHANGED, { facing: pc.facing })
  }

  /** Emit `PLAYER_ACTION_PRESSED` once per press of Space/Enter; `TriggerSystem` fires what the hero faces. */
  private emitAction(pc: PlayerActorComponent, session: PlayerSessionComponent, input: InputSourceComponent): void {
    const { lastTileX: tileX, lastTileY: tileY } = session
    if (tileX !== null && tileY !== null && input.actionHeld && !session.actionWasHeld) {
      this.events.emit(EngineEvent.PLAYER_ACTION_PRESSED, { tileX, tileY, facing: pc.facing })
    }
    // A locked run masks `actionHeld`, but the button is still down:
    // `confirmHeld` comes through the lock, so the press that closed a box
    // cannot read as a new one once the lock lifts.
    session.actionWasHeld = input.actionHeld || input.confirmHeld
  }

  /** Record the tile the hero is known to be on, and the way they face. */
  private rememberStanding(): void {
    const session = this.scene && SessionState.get(this.scene, PlayerSessionComponent)
    if (!session || !this.playerComponent || session.lastTileX === null || session.lastTileY === null) return
    this.rememberPosition(session.lastTileX, session.lastTileY, this.playerComponent.facing)
  }

  /**
   * Write where this player stands into their half of the save record.
   *
   * Only when they arrive, enter another tile or turn, because that is the
   * resolution a save has: writing every frame would be the same record a
   * hundred times a second. Arriving is no tile change (nobody walked onto
   * the tile, so nothing there may go off), hence {@link rememberStanding}.
   */
  private rememberPosition(tileX: number, tileY: number, facing: Facing): void {
    const scene = this.scene
    if (!scene) return
    const save = SessionState.get(scene, GameSaveStateComponent)
    if (!save) return
    const mapId = this.mapResource.mapData?.id ?? null
    const changed = save.commit((record) => {
      record.players[this.localPlayerId] ??= emptyPlayerRecord()
      const mine = record.players[this.localPlayerId]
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
