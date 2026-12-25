import { type Entity, type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { CombatSessionComponent } from '../components/combat-session.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { InvulnerableUntilComponent } from '../components/invulnerable-until.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { buildPlacementEntity } from '../entity/spawn-placement.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { leaveRemovalToList } from '../services/defeat-list.ts'
import { isHeroOnTile } from '../services/placed-stepper.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { GameSaveStateComponent, heldViewOf, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { isHeroOf } from '../services/save-snapshot.ts'
import { combatSession, findPlayerActor } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How long a defeated hostile stays away before coming back. */
const RESPAWN_MS = 5000
/** Breathing room for a hero who gets up again or goes on from a save, where an enemy may stand beside them. */
const GRACE_MS = 2000

/**
 * What a defeated body does: pay out, drop, disappear, and — if the
 * author asked for it — come back.
 *
 * Reacts to `ENTITY_DEFEATED`, which `StatsSystem` emits when hit points
 * reach zero. The split matters: "hp hit zero" is a `stats` fact,
 * "it drops a heart and respawns in five seconds" is `combat-action`'s
 * rule, and keeping the second out of the first is what lets a different
 * combat system reuse the same hit points.
 *
 * **Nothing here is a `Command` or a project op, deliberately.** A drop
 * and a respawn are playtest state, not map data: they last as long as
 * the run (`MapScene.rebuildThings`), and must never
 * reach the undo stack or a remote peer — playing the game is not editing
 * it. The precedent is `PlayerSystem`, which `scene.add`s the hero the
 * same way. The map's `objectPlacements` array is read here and never
 * written.
 *
 * The one thing that outlasts the scene is that an enemy which does not come
 * back is gone: `THING_REMOVED`, as for something picked up, and
 * `InventorySystem` writes it into the save record. When it has a list of its
 * own ("It is defeated") that is still waiting, the list says it instead.
 *
 * That list belongs to `core`'s `TriggerSystem`, which hears the defeat first:
 * it is on its way before the body goes.
 *
 * **The hero's own defeat ends the run**: it emits `GAME_OVER`, and the page
 * is `GameOverSystem`'s. A project that wants no such end says
 * `heroGetsUp: true` in the settings of `combat-action`; the hero then stands
 * up on the spot. Only the hero this device plays: another player's is theirs.
 *
 * Stateless — the respawn queue lives on {@link CombatSessionComponent}.
 */
export class DefeatSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly entityLibrary: readonly EntityDefinition[] = [],
    private readonly registry?: ComponentSpecRegistry,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
    private readonly heroGetsUp = false,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene

    this.subscriptions.add(
      this.events.on(EngineEvent.ENTITY_DEFEATED, ({ entityId }) => {
        const entity = world.entityManager.getById(entityId)
        if (!entity) return
        if (isHeroOf(entity, this.localPlayerId)) this.defeatHero(entity, scene)
        else if (entity.get(HostileComponent)) this.defeatHostile(entity, scene)
      }),
      this.events.on(EngineEvent.SAVE_LOADED, () => {
        const hero = findPlayerActor(scene)
        if (hero) this.spare(hero, scene, false)
      }),
      // The end of a run puts everybody back, so nobody is still due.
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        const session = running ? null : SessionState.get(scene, CombatSessionComponent)
        if (session) session.respawns = []
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    if (!SessionState.get(scene, RuntimeModeComponent)) return

    const session = combatSession(scene)
    if (session.respawns.length === 0) return

    const due = session.respawns.filter(
      (entry) => entry.atMs <= session.nowMs && !this.isTaken(entry.placementId, scene),
    )
    if (due.length === 0) return
    session.respawns = session.respawns.filter((entry) => !due.includes(entry))
    for (const entry of due) this.respawn(entry.placementId, scene)
  }

  /** Pay out, drop, remove, and queue the comeback. */
  private defeatHostile(entity: Entity, scene: Scene): void {
    const hostile = entity.get(HostileComponent)
    if (!hostile) return
    const session = combatSession(scene)

    const player = this.playerId(scene)
    if (player !== null && hostile.expReward > 0) {
      this.events.emit(EngineEvent.EXPERIENCE_GAINED, { entityId: player, amount: hostile.expReward })
    }

    const tile = entity.get(TileTransformComponent)
    if (hostile.dropItemId && tile && Math.random() < hostile.dropChance) {
      this.spawnDrop(hostile.dropItemId, tile, scene)
    }

    const placementId = entity.get(PlacementIdComponent)?.id
    if (hostile.respawn && placementId) {
      session.respawns.push({ placementId, atMs: session.nowMs + RESPAWN_MS })
    }
    if (!hostile.respawn && placementId && !leaveRemovalToList(scene, placementId)) {
      this.events.emit(EngineEvent.THING_REMOVED, { placementId })
    }
    scene.world.entityManager.removeEntity(entity)
    this.logger.info(`[DefeatSystem] defeated ${placementId ?? entity.id}`)
  }

  /**
   * Put a pickup on the ground where the hostile fell.
   *
   * Built through the ordinary spawn pipeline from an INLINE definition,
   * so the drop gets the same graphic, tile transform and `item` + walk-
   * onto `trigger` composition an authored pickup would — and
   * `ItemPickupSystem` collects it with no special case. The synthetic
   * placement is never added to the map.
   *
   * **Where the drop's looks come from.** `hostile.dropItemId` is a bare
   * id, so this resolves it against the entity library: an author who
   * makes a `heart` entity with a `visual` gets a heart on the ground,
   * and its `item` / `trigger` components are only filled in when it
   * carries none. Without a match the drop is the bare pair, which in
   * runtime mode renders nothing — an invisible pickup is the honest cost
   * of `dropItemId` having no appearance anywhere until `item-def` ships
   * (TODO.md), and inventing a placeholder icon here would hide it.
   */
  private spawnDrop(itemId: string, tile: TileTransformComponent, scene: Scene): void {
    const id = `drop:${itemId}:${tile.tileX},${tile.tileY}:${Math.floor(Math.random() * 1e9)}`
    const authored = this.entityLibrary.find((candidate) => candidate.id === itemId)
    const components = [...(authored?.components ?? [])]
    if (!components.some((component) => component.type === 'item')) {
      components.push({ type: 'item', itemId, qty: 1 })
    }
    if (!components.some((component) => component.type === 'trigger')) {
      components.push({ type: 'trigger', on: 'walk-onto', once: true })
    }

    const definition: EntityDefinition = { id, name: authored?.name ?? itemId, components }
    const placement: ObjectPlacement = {
      id,
      layerId: tile.layerId,
      tileX: tile.tileX,
      tileY: tile.tileY,
      inline: definition,
    }
    scene.add(this.build(placement, definition))
  }

  /** Whether the hero stands where the placement comes back. It may block its tile, and they would be inside. */
  private isTaken(placementId: string, scene: Scene): boolean {
    const player = findPlayerActor(scene)
    const map = this.mapResource.mapData
    const placement = map?.objectPlacements?.find((candidate) => candidate.id === placementId)
    if (!player || !map || !placement) return false
    const size = { width: map.tileWidth, height: map.tileHeight }
    return isHeroOnTile(actorFoot(player), placement.tileX, placement.tileY, size)
  }

  /** Rebuild a placement that was defeated earlier. */
  private respawn(placementId: string, scene: Scene): void {
    const placement = this.mapResource.mapData?.objectPlacements?.find((candidate) => candidate.id === placementId)
    if (!placement) return
    const definition = resolvePlacementDefinition(placement, this.entityLibrary)
    if (!definition) return
    scene.add(this.build(placement, definition))
    this.logger.info(`[DefeatSystem] respawned ${placementId}`)
  }

  /**
   * One spawn-pipeline call, with the map's layers resolved.
   *
   * **Always `runtime: true`.** Everything this system spawns is spawned
   * *during play*, so it must never wear the editor's cell frame or its
   * marker diamonds — that chrome is for authoring and the player must
   * not see it.
   */
  private build(placement: ObjectPlacement, definition: EntityDefinition): Entity {
    const layersById = new Map((this.mapResource.mapData?.layers ?? []).map((layer) => [layer.id, layer]))
    return buildPlacementEntity(placement, definition, this.mapResource, layersById, this.registry, {
      runtime: true,
      world: this.scene ? SessionState.get(this.scene, GameSaveStateComponent)?.world : undefined,
      held: this.scene ? heldViewOf(SessionState.get(this.scene, GameSaveStateComponent)) : undefined,
    })
  }

  private defeatHero(entity: Entity, scene: Scene): void {
    if (!this.heroGetsUp) {
      this.events.emit(EngineEvent.GAME_OVER, {})
      return
    }
    const live = entity.get(StatsRuntimeComponent)
    if (live) live.hp = live.maxHp

    this.spare(entity, scene, true)
  }

  /** Nothing hurts `hero` for a moment. `isShown` = they blink meanwhile. */
  private spare(hero: Entity, scene: Scene, isShown: boolean): void {
    const untilMs = combatSession(scene).nowMs + GRACE_MS
    const until = hero.get(InvulnerableUntilComponent)
    if (until) Object.assign(until, { untilMs, isShown })
    else hero.addComponent(new InvulnerableUntilComponent(untilMs, isShown))
  }

  /** The player's runtime entity id, or `null` before the hero spawned. */
  private playerId(scene: Scene): number | null {
    for (const entity of scene.entities) {
      if (entity.get(PlayerComponent)) return entity.id
    }
    return null
  }
}
