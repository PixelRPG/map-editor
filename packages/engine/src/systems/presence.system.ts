import {
  type Actor,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import { ReturningThingsComponent } from '../components/returning-things.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { TriggerFiredComponent } from '../components/trigger-fired.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { presenceCondition } from '../entity/presence-condition.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { isBroken } from '../services/breaking.ts'
import { willBeRemovedByList } from '../services/defeat-list.ts'
import { forgetTile, tileInRun } from '../services/moved-things.ts'
import { buildInRun, isThere } from '../services/presence.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { isHeroInTile } from '../services/stands-on-tile.ts'
import { wentOffOn } from '../services/went-off.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { sitsOut } from '../services/heroes.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** What the system needs; the runtime context of a game system has it all. */
export interface PresenceWorld {
  readonly events: EventEmitter<EngineEventMap>
  readonly mapResource: MapResource
  readonly entityLibrary: readonly EntityDefinition[]
  readonly componentRegistry?: ComponentSpecRegistry
}

/** Something that nobody can bump into, talk to or take. */
const isOnlyLooks = ({ components }: EntityDefinition) =>
  components.every(({ type }) => type === 'visual' || type === 'presence')

/**
 * Keeps the things of a run that are "only there when …" in step with the save
 * record, and writes down who is gone for good (`world.removedThings`; whoever
 * emits `THING_REMOVED` takes the body away). What "not there" means is said
 * in `services/presence.ts`.
 *
 * Two of them wait:
 * - **Who is in the middle of a list** goes when it is over, or a talk that
 *   makes its own condition false would break off.
 * - **Who would come where the hero stands** comes when they have left the
 *   tile, or a wall would stand around them. What is only to be seen comes at once.
 *
 * A friend who comes along, or did until a moment ago, is the business of
 * `CompanionSystem` until the next door; an enemy that is due to come back,
 * that of `DefeatSystem`.
 *
 * It looks when the revision of the record moves, like `StateSystem`, and in
 * every frame only while somebody waits.
 */
export class PresenceSystem extends System {
  static priority = SystemPriority.Highest
  public readonly systemType = SystemType.Update
  /** Who comes and goes also depends on lists and on where heroes stand, so whoever looks on is told. */
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private heroes: Query<typeof PlayerComponent> | null = null
  private things: Query<typeof PlacementIdComponent> | null = null
  private seenRevision = -1
  private someoneWaits = false

  constructor(private readonly game: PresenceWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.heroes = world.queryManager.createQuery([PlayerComponent])
    this.things = world.queryManager.createQuery([PlacementIdComponent])
    this.subscriptions.add(
      this.game.events.on(EngineEvent.THING_REMOVED, ({ placementId }) => this.remember(placementId)),
      // A walk that is skipped finds the way as free as a played one does.
      this.game.events.on(EngineEvent.FRAME_SKIPPED, () => {
        this.onUpdate()
        world.entityManager.processEntityRemovals()
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.heroes = null
    this.things = null
  }

  public onUpdate(): void {
    const scene = this.scene
    if (!scene || !isRuntimeModeActive(scene)) return
    const store = SessionState.get(scene, GameSaveStateComponent)
    // The things were built for this record. Friends come as the hero arrives, so before that nobody is missing.
    if (!store || !SessionState.get(scene, PlayerSessionComponent)?.wasInRuntime) return
    if (store.revision === this.seenRevision && !this.someoneWaits) return
    this.seenRevision = store.revision
    this.someoneWaits = false
    const conditional = this.conditionalThings()
    if (conditional.length === 0) return
    const live = new Map(this.things?.entities.map((entity) => [entity.get(PlacementIdComponent)?.id, entity]))
    for (const [placement, definition] of conditional) {
      const body = live.get(placement.id)
      if (isThere(placement, definition, store)) {
        if (!body) this.bring(scene, placement, definition)
      } else if (body) this.take(scene, body)
    }
  }

  /** The things of this map that are not always there, with what they are. */
  private conditionalThings(): [ObjectPlacement, EntityDefinition][] {
    const { entityLibrary, mapResource } = this.game
    const inLibrary = new Set(
      entityLibrary.filter(({ components }) => presenceCondition(components)).map(({ id }) => id),
    )
    return (mapResource.mapData?.objectPlacements ?? []).flatMap((placement) => {
      const own = placement.inline?.components ?? placement.overrides?.components ?? []
      if (!presenceCondition(own) && !(placement.defId && inLibrary.has(placement.defId))) return []
      const definition = resolvePlacementDefinition(placement, entityLibrary)
      // The place may say "always" where the library does not.
      return definition && presenceCondition(definition.components) ? [[placement, definition]] : []
    })
  }

  private take(scene: Scene, body: Entity): void {
    if (body.has(CompanionComponent)) return
    if (body.has(ActionRunComponent)) this.someoneWaits = true
    else if (body.isActive) scene.world.entityManager.removeEntity(body)
  }

  private bring(scene: Scene, placement: ObjectPlacement, definition: EntityDefinition): void {
    const { mapResource, componentRegistry = BUILT_IN_COMPONENT_SPECS } = this.game
    const isDue = SessionState.get(scene, ReturningThingsComponent)?.things.some(
      ({ placementId }) => placementId === placement.id,
    )
    if (isDue || isBroken(scene, placement.id) || willBeRemovedByList(scene, placement.id)) return
    const world = SessionState.get(scene, GameSaveStateComponent)?.world
    const tile = tileInRun(placement, definition, mapResource, componentRegistry, world)
    if (!isOnlyLooks(definition) && this.isHeroOn(tile)) {
      this.someoneWaits = true
      return
    }
    const body = buildInRun(scene, placement, definition, mapResource, componentRegistry)
    // It is the same visit, so what goes off once in a visit does not again.
    if (body.get(TriggerComponent)?.once && wentOffOn(scene, mapResource.mapData?.id).includes(placement.id)) {
      body.addComponent(new TriggerFiredComponent())
    }
    scene.add(body as Actor)
  }

  /**
   * Whether a hero is on that tile, with one foot at least. One who only touches it is beside it: when a lit lamp
   * takes the place of a dark one, a wait for them would be a gap they walk through, into what the lamp shuts off.
   */
  private isHeroOn(tile: TileCoord): boolean {
    const map = this.game.mapResource.mapData
    if (!map) return false
    const size = { width: map.tileWidth, height: map.tileHeight }
    return (this.heroes?.entities ?? []).some((hero) => !sitsOut(hero) && isHeroInTile(hero as Actor, tile, size))
  }

  private remember(placementId: string): void {
    const scene = this.scene
    const store = scene ? SessionState.get(scene, GameSaveStateComponent) : undefined
    if (!scene || !store) return
    const changed = store.commit(({ world }) => {
      if (!world.removedThings.includes(placementId)) world.removedThings.push(placementId)
      forgetTile(world, placementId)
    })
    if (changed) SessionState.notifyMutation(scene, store)
  }
}
