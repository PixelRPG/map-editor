import {
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { EntityStatesComponent } from '../components/entity-states.component.ts'
import {
  conditionStateFor,
  EMPTY_HELD,
  EMPTY_WORLD,
  GameSaveStateComponent,
  type HeldView,
  heldViewOf,
  type WorldRecord,
} from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { applyOverlay, effectiveComponents, matchState, type OverlayContext } from '../entity/state-overlay.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { mapHeightPx } from '../services/depth-sort.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type StatesQuery = Query<typeof EntityStatesComponent>

/**
 * Resolves each entity's active {@link EntityState} against the flag
 * store and rebuilds the entity from it — the runtime half of the no-code
 * behaviour tier (classic event pages, modernised).
 *
 * First matching state wins; no match restores the base composition. A
 * state without a `when` is never auto-activated.
 *
 * **What a state may change** is `OVERLAYABLE_COMPONENT_TYPES`
 * (`actions`, `visual`, `collision`): the entity keeps its identity and
 * every component a system attached at runtime, and only the spec-built
 * components of the changed types are replaced (`applyOverlay`). Design:
 * `docs/concepts/state-overlays.md`.
 *
 * **Where in the frame:** `Highest`, registered before the collision
 * systems, so a collider that appears or vanishes is seen by the
 * collision pass of the SAME frame. The price is one frame between a
 * `set-flag` and the new picture.
 *
 * **What it costs:** one compare per state-bearing entity per frame. The
 * store's revision moves only on an accepted write, and an entity that
 * has seen it is skipped. Resolution stays polled rather than
 * event-driven, so it covers things spawned after a flag was set and
 * needs no ordering agreement with {@link FlagSystem}.
 *
 * Gated on `RuntimeModeComponent` — the editor always shows the base
 * composition.
 */
export class StateSystem extends System {
  static priority = SystemPriority.Highest
  public readonly systemType = SystemType.Update

  /** How many entities this system has resolved — what the version skip is measured by. */
  public resolutions = 0

  private statesQuery: StatesQuery | null = null
  private scene: Scene | null = null
  /** The session's union bag, rebuilt only when the record's revision moves. */
  private held: HeldView = EMPTY_HELD
  private heldRevision = -1
  private readonly subscriptions = new SubscriptionScope()

  /**
   * @param mapResource the map the scene shows; without it components are
   *   rebuilt but a changed picture is not (a headless rig).
   * @param registry the components this project may build.
   * @param events the engine bus; a skipped walk has to find a gate as open as a played one does.
   */
  constructor(
    private readonly mapResource: MapResource | null = null,
    private readonly registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
    private readonly events?: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.statesQuery = world.queryManager.createQuery([EntityStatesComponent])
    if (this.events) {
      this.subscriptions.add(this.events.on(EngineEvent.FRAME_SKIPPED, ({ elapsedMs }) => this.onUpdate(elapsedMs)))
    }
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    const scene = this.scene
    if (!scene || !this.statesQuery) return
    if (!SessionState.get(scene, RuntimeModeComponent)) return

    const store = SessionState.get(scene, GameSaveStateComponent)
    // A scene with no record reads as one at revision 0; stores count from 1.
    const revision = store?.revision ?? 0
    const world = store?.world ?? EMPTY_WORLD
    // A bag change is a record write, so it raises the same revision a flag
    // does: one integer compare per thing, and the union is built once.
    if (this.heldRevision !== revision) {
      this.held = heldViewOf(store)
      this.heldRevision = revision
    }
    for (const entity of this.statesQuery.entities) {
      const states = entity.get(EntityStatesComponent)
      if (states && states.seenRevision !== revision) this.resolve(entity, states, world, revision)
    }
  }

  /** Apply the first matching state (or the base) to one entity. */
  private resolve(entity: Entity, states: EntityStatesComponent, world: WorldRecord, revision: number): void {
    // The view this entity sees: the world's shared values with its own
    // placement's thing-scoped values layered on top. Built per entity
    // because `scope: 'thing'` means "one memory per placement" — two
    // chests reading one flag read two different values.
    const view = conditionStateFor(world, entity.get(PlacementIdComponent)?.id ?? null, this.held)
    const nextId = matchState(states.states, view)?.id ?? null
    states.seenRevision = revision
    this.resolutions++
    if (nextId === states.activeStateId) return

    const prev = effectiveComponents(states.baseComponents, states.states, states.activeStateId)
    const next = effectiveComponents(states.baseComponents, states.states, nextId)
    states.activeStateId = nextId
    applyOverlay(entity, next, prev, this.contextFor(entity))
  }

  private contextFor(entity: Entity): OverlayContext {
    const at = entity.get(TileTransformComponent)
    const mapData = this.mapResource?.mapData
    const layer = mapData?.layers.find((l) => l.id === at?.layerId)
    return {
      registry: this.registry,
      mapResource: this.mapResource,
      spawn: {
        placementId: entity.get(PlacementIdComponent)?.id ?? '',
        tileX: at?.tileX ?? 0,
        tileY: at?.tileY ?? 0,
        tileWidth: mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
        tileHeight: mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
      },
      // A friend who comes along is on the hero's plane, and on no layer of this map.
      plane: entity.has(CompanionComponent) ? 'hero' : (layer?.plane ?? DEFAULT_LAYER_PLANE),
      elevation: layer?.elevation ?? 0,
      mapHeight: mapHeightPx(mapData),
      runtime: true,
    }
  }
}
