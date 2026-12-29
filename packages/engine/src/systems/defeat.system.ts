import { bodyOf } from '../services/body-name.ts'
import {
  type Actor,
  type Entity,
  type EventEmitter,
  Logger,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { heroOf, heroesIn, isHeroOf, nearestHero } from '../services/heroes.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { CombatSessionComponent } from '../components/combat-session.component.ts'
import { HeroFightComponent } from '../components/hero-fight.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { InvulnerableUntilComponent } from '../components/invulnerable-until.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { type ReturningThing, ReturningThingsComponent } from '../components/returning-things.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { leaveRemovalToList } from '../services/defeat-list.ts'
import { placementById } from '../services/map-lookup.ts'
import { buildInRun, isThere } from '../services/presence.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { isUnseenPlace } from '../services/unseen-place.ts'
import { combatSession } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How long a defeated hostile stays away at least, before it comes back where nobody looks. */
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
 * `PresenceSystem` writes it into the save record. When it has a list of its
 * own ("It is defeated") that is still waiting, the list says it instead.
 *
 * That list belongs to `core`'s `TriggerSystem`, which hears the defeat first:
 * it is on its way before the body goes.
 *
 * **The hero's own defeat ends the run**: it emits `GAME_OVER`, and the page
 * is `GameOverSystem`'s. A project that wants no such end says
 * `heroGetsUp: true` in the settings of `combat-action`; the hero then stands
 * up on the spot. So does the hero of every player but the first, whatever the
 * project says: nobody ends the game for the one who goes on playing.
 *
 * Stateless — who comes back lives on {@link ReturningThingsComponent}.
 */
export class DefeatSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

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
      this.events.on(EngineEvent.ENTITY_DEFEATED, ({ who, playerId }) => {
        const entity = bodyOf(scene, who)
        if (!entity) return
        if (entity.has(PlayerComponent)) this.defeatHero(entity, scene)
        else if (entity.get(HostileComponent)) this.defeatHostile(entity, scene, playerId)
      }),
      this.events.on(EngineEvent.SAVE_LOADED, () => {
        for (const hero of heroesIn(scene)) this.spare(hero, scene, false)
      }),
      // The end of a run puts everybody back, so nobody is still due. The next
      // hero can be hurt from the start, and strike.
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        if (running) return
        SessionState.unset(scene, CombatSessionComponent)
        for (const hero of heroesIn(scene)) hero.removeComponent(HeroFightComponent, true)
        SessionState.unset(scene, ReturningThingsComponent)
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
    if (!isRuntimeModeActive(scene)) return

    const away = SessionState.get(scene, ReturningThingsComponent)?.things ?? []
    if (away.length === 0) return

    const { nowMs } = combatSession(scene)
    const due = away.filter((entry) => entry.atMs <= nowMs && this.isFree(entry.placementId, scene))
    if (due.length === 0) return
    this.setAway(
      scene,
      away.filter((entry) => !due.includes(entry)),
    )
    for (const entry of due) this.respawn(entry.placementId, scene)
  }

  private setAway(scene: Scene, things: readonly ReturningThing[]): void {
    SessionState.set(scene, new ReturningThingsComponent(things))
  }

  /**
   * Pay out, drop, remove, and queue the comeback. The experience is for the hero of
   * `playerId`, who struck the last blow, else for the one who stands nearest.
   */
  private defeatHostile(entity: Entity, scene: Scene, playerId: string | undefined): void {
    const hostile = entity.get(HostileComponent)
    if (!hostile) return

    const struck = playerId === undefined ? null : heroOf(scene, playerId)
    const winner = struck ?? nearestHero(heroesIn(scene), actorFoot(entity as Actor))
    const winnerId = winner?.get(PlayerComponent)?.playerId
    if (winnerId !== undefined && hostile.expReward > 0) {
      this.events.emit(EngineEvent.EXPERIENCE_GAINED, { playerId: winnerId, amount: hostile.expReward })
    }

    const tile = entity.get(TileTransformComponent)
    if (hostile.dropItemId && tile && Math.random() < hostile.dropChance) {
      this.spawnDrop(hostile.dropItemId, tile, scene)
    }

    const placementId = entity.get(PlacementIdComponent)?.id
    if (hostile.respawn && placementId) {
      const away = SessionState.get(scene, ReturningThingsComponent)?.things ?? []
      this.setAway(scene, [...away, { placementId, atMs: combatSession(scene).nowMs + RESPAWN_MS }])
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
   * runtime mode renders nothing; a placeholder icon here would hide that
   * the author has made no such thing.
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
    scene.add(buildInRun(scene, placement, definition, this.mapResource, this.registry))
  }

  /** Whether nobody has the place before their nose: one that is back on top of whoever beat it is no fight won. */
  private isFree(placementId: string, scene: Scene): boolean {
    const map = this.mapResource.mapData
    const placement = placementById(map, placementId)
    if (!map || !placement) return true
    return isUnseenPlace(scene, map, heroesIn(scene), placement)
  }

  /** Rebuild a placement that was defeated earlier. */
  private respawn(placementId: string, scene: Scene): void {
    const placement = placementById(this.mapResource.mapData, placementId)
    if (!placement) return
    const definition = resolvePlacementDefinition(placement, this.entityLibrary)
    if (!definition) return
    // Sent away meanwhile, or "only there when" does not hold any more: `PresenceSystem` brings it when it does.
    if (!isThere(placement, definition, SessionState.get(scene, GameSaveStateComponent))) return
    scene.add(buildInRun(scene, placement, definition, this.mapResource, this.registry))
    this.logger.info(`[DefeatSystem] respawned ${placementId}`)
  }

  private defeatHero(entity: Entity, scene: Scene): void {
    if (!this.heroGetsUp && isHeroOf(entity, this.localPlayerId)) {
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
}
