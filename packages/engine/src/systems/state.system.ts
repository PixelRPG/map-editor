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
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { isBlocking, opensTheWay } from '../entity/opens-the-way.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { applyOverlay, effectiveComponents, matchState, type OverlayContext } from '../entity/state-overlay.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { depthSpan } from '../services/depth-sort.ts'
import { depthMap } from '../services/tile-cover.ts'
import { layerById } from '../services/map-lookup.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { isHeroInTile, isSomebodyInTile } from '../services/stands-on-tile.ts'
import type { ComponentData } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type StatesQuery = Query<typeof EntityStatesComponent>
type HeroQuery = Query<typeof PlayerActorComponent>

/** `seenRevision` of a thing nobody has looked at yet, or that is looked at again in the next frame. */
const UNSEEN = -1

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
 * **Nobody is caught.** What would begin to block the way stays as it is
 * until its tile is free, and is asked in every frame until then. A hero who
 * arrives inside a shut gate (saved in it, or sent there) finds it open.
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
  public readonly kind = 'shows'

  /** How many entities this system has resolved — what the version skip is measured by. */
  public resolutions = 0

  private statesQuery: StatesQuery | null = null
  private heroes: HeroQuery | null = null
  private hasArrived = false
  private readonly onHero = (): void => {
    this.hasArrived = true
  }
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
    this.heroes = world.queryManager.createQuery([PlayerActorComponent])
    this.heroes.entityAdded$.subscribe(this.onHero)
    this.hasArrived = this.heroes.entities.length > 0
    if (this.events) {
      this.subscriptions.add(this.events.on(EngineEvent.FRAME_SKIPPED, ({ elapsedMs }) => this.onUpdate(elapsedMs)))
    }
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.heroes?.entityAdded$.unsubscribe(this.onHero)
    this.heroes = null
  }

  public onUpdate(_elapsed: number): void {
    const scene = this.scene
    if (!scene || !this.statesQuery) return
    if (!isRuntimeModeActive(scene)) return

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
    if (this.hasArrived) this.openForArrivals()
  }

  /** Apply the first matching state (or the base) to one entity. */
  private resolve(entity: Entity, states: EntityStatesComponent, world: WorldRecord, revision: number): void {
    // The view this entity sees: the world's shared values with its own
    // placement's thing-scoped values layered on top. Built per entity
    // because `scope: 'thing'` means "one memory per placement" — two
    // chests reading one flag read two different values.
    const view = conditionStateFor(world, entity.get(PlacementIdComponent)?.id ?? null, this.held)
    const nextId = matchState(states.states, view)?.id ?? null
    this.resolutions++
    const isNews = states.seenRevision !== UNSEEN
    states.seenRevision = revision
    if (nextId === states.activeStateId) return

    const isShutting = !isBlocking(partsOf(states, states.activeStateId)) && isBlocking(partsOf(states, nextId))
    if (isShutting && this.isSomebodyIn(entity)) states.seenRevision = UNSEEN
    else {
      if (isNews) this.tellOpened(entity, states, nextId)
      this.turnInto(entity, states, nextId)
    }
  }

  private tellOpened(entity: Entity, states: EntityStatesComponent, nextId: string | null): void {
    const at = entity.get(TileTransformComponent)
    if (!at || !opensTheWay(states.baseComponents, states.states)) return
    if (!isBlocking(partsOf(states, states.activeStateId)) || isBlocking(partsOf(states, nextId))) return
    const { width, height } = this.tileSize()
    this.events?.emit(EngineEvent.WAY_OPENED, { x: (at.tileX + 0.5) * width, y: (at.tileY + 0.5) * height })
  }

  private turnInto(entity: Entity, states: EntityStatesComponent, nextId: string | null): void {
    const prev = partsOf(states, states.activeStateId)
    states.activeStateId = nextId
    applyOverlay(entity, partsOf(states, nextId), prev, this.contextFor(entity))
  }

  /** A hero who begins inside something shut that has a state to let them out. */
  private openForArrivals(): void {
    this.hasArrived = false
    for (const entity of this.statesQuery?.entities ?? []) {
      const states = entity.get(EntityStatesComponent)
      const at = entity.get(TileTransformComponent)
      if (!states || !at || !isBlocking(partsOf(states, states.activeStateId))) continue
      if (!this.heroes?.entities.some((hero) => isHeroInTile(hero as Actor, at, this.tileSize()))) continue
      const open = [null, ...states.states.map(({ id }) => id)].find((id) => !isBlocking(partsOf(states, id)))
      if (open === undefined) continue
      this.turnInto(entity, states, open)
      states.seenRevision = UNSEEN
    }
  }

  private isSomebodyIn(entity: Entity): boolean {
    const at = entity.get(TileTransformComponent)
    const size = this.tileSize()
    return !!at && !!this.scene?.entities.some((body) => body !== entity && isSomebodyInTile(body, at, size))
  }

  private tileSize(): { width: number; height: number } {
    const map = this.mapResource?.mapData
    return {
      width: map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
      height: map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    }
  }

  private contextFor(entity: Entity): OverlayContext {
    const at = entity.get(TileTransformComponent)
    const mapData = this.mapResource?.mapData
    const { width, height } = this.tileSize()
    const layer = layerById(mapData, at?.layerId)
    return {
      registry: this.registry,
      mapResource: this.mapResource,
      spawn: {
        placementId: entity.get(PlacementIdComponent)?.id ?? '',
        tileX: at?.tileX ?? 0,
        tileY: at?.tileY ?? 0,
        tileWidth: width,
        tileHeight: height,
      },
      plane: layer?.plane ?? DEFAULT_LAYER_PLANE,
      elevation: layer?.elevation ?? 0,
      map: this.mapResource ? depthMap(this.mapResource) : depthSpan(null),
      runtime: true,
    }
  }
}

const partsOf = ({ baseComponents, states }: EntityStatesComponent, stateId: string | null): ComponentData[] =>
  effectiveComponents(baseComponents, states, stateId)
