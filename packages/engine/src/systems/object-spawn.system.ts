import { Actor, type Entity, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { basePlacementDefinition, resolvePlacementDefinition } from '../entity/data-access.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { buildPlacementEntity, placementSpawnWarnings } from '../entity/spawn-placement.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { GameSaveStateComponent, heldViewOf } from '../components/game-save-state.component.ts'
import { areObjectsVisible } from '../services/editor-view.ts'
import { isThere } from '../services/presence.ts'
import { isWorldAlive } from '../services/runtime-mode.ts'
import type { EntityDefinition, LayerData, ObjectPlacement } from '../types/data/index.ts'
import type { Bits } from '../utils/in-slices.ts'
import { SessionState } from '../utils/session-state.ts'

/** A thing that is built and not on the map yet. */
interface Prepared {
  /** Its entry in the library as it was then. */
  readonly entry: EntityDefinition | null
  readonly def: EntityDefinition | null
  readonly body: Entity
  /** Of the save record it was built for, see {@link followsRecord}. */
  readonly revision: number | undefined
}

/**
 * Walks `MapData.objectPlacements` on first scene activate and spawns one
 * Excalibur entity per placement. Composition is **registry-driven**: a
 * placement resolves to its {@link EntityDefinition} (inline or library +
 * overrides), and {@link buildPlacementEntity} instantiates the entity by
 * walking the definition's `components[]` through the component registry —
 * no per-kind switch. See `docs/concepts/entity-and-appearance-model.md`.
 *
 * Runs **once** at scene activate (a fresh `MapScene` + system per
 * `Engine.loadMap`). Entities persist for the scene's lifetime.
 */
export class ObjectSpawnSystem extends System {
  public readonly systemType = SystemType.Update
  private readonly logger = Logger.getInstance()
  private readonly prepared = new Map<ObjectPlacement, Prepared>()
  private hasSpawned = false
  private layersById: ReadonlyMap<string, LayerData> | null = null

  constructor(
    private readonly mapResource: MapResource,
    private readonly entityLibrary: readonly EntityDefinition[] = [],
    /**
     * The components this project may use — normally
     * `effectiveComponentRegistry(projectData)`. A component whose game
     * system is switched off is absent from it and is therefore skipped
     * at build time: dormant, not missing.
     */
    private readonly registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
    /** Who of this map is not at home, because they came along with the hero. */
    private readonly awayIds: () => ReadonlySet<string> = () => new Set(),
  ) {
    super()
  }

  public onInitialize(_world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(_world, scene)
    this.spawnAll(scene)
  }

  public onUpdate(_elapsed: number): void {
    // No per-frame work — entities live on the scene from initialize() onwards.
  }

  /**
   * Build the things of a map that nobody plays yet, before the scene begins, which puts them there.
   * The run goes on meanwhile, and somebody may build in the library: whoever it matters to is built anew then.
   */
  *prepare(scene: Scene): Bits<void> {
    const store = SessionState.get(scene, GameSaveStateComponent)
    for (const placement of this.mapResource.mapData?.objectPlacements ?? []) {
      const thing = this.lookUp(placement)
      if (thing.def && this.isHere(scene, placement, thing.def)) {
        this.prepared.set(placement, {
          ...thing,
          entry: this.entryOf(placement),
          body: this.build(scene, placement, thing.def),
          revision: store?.revision,
        })
      }
      yield
    }
  }

  private spawnAll(scene: Scene): void {
    const placements = this.mapResource.mapData?.objectPlacements ?? []
    const objectsVisible = areObjectsVisible(scene)
    const revision = SessionState.get(scene, GameSaveStateComponent)?.revision
    const away = this.awayIds()
    for (const placement of placements) {
      if (away.has(placement.id)) continue
      const built = this.prepared.get(placement)
      const prepared = built?.entry === this.entryOf(placement) ? built : undefined
      const { def } = prepared ?? this.lookUp(placement)
      if (!def || !this.isHere(scene, placement, def)) continue
      const isAsBuilt = prepared && (prepared.revision === revision || !followsRecord(def))
      const entity = isAsBuilt ? prepared.body : this.build(scene, placement, def)
      // Respect the global objects toggle (Layers page "Objects" row).
      if (entity instanceof Actor && !objectsVisible) entity.graphics.isVisible = false
      scene.add(entity)
    }
    this.prepared.clear()
    this.hasSpawned = true
  }

  /** Whether the things are on the map: from then on somebody else keeps them as the library has them. */
  get isDone(): boolean {
    return this.hasSpawned
  }

  private entryOf(placement: ObjectPlacement): EntityDefinition | null {
    return basePlacementDefinition(placement, this.entityLibrary)
  }

  /** What `placement` is, with a warning for every gap in it (a dangling `defId`, a required field without a value). */
  private lookUp(placement: ObjectPlacement): { readonly def: EntityDefinition | null } {
    const def = resolvePlacementDefinition(placement, this.entityLibrary)
    for (const warning of placementSpawnWarnings(placement, def, this.registry)) {
      this.logger.warn(`[ObjectSpawnSystem] ${warning}`)
    }
    return { def }
  }

  /** The editor shows what is on the map, not what a run has left of it. */
  private isHere(scene: Scene, placement: ObjectPlacement, def: EntityDefinition): boolean {
    return !isWorldAlive(scene) || isThere(placement, def, SessionState.get(scene, GameSaveStateComponent))
  }

  private build(scene: Scene, placement: ObjectPlacement, def: EntityDefinition): Entity {
    const store = SessionState.get(scene, GameSaveStateComponent)
    this.layersById ??= new Map((this.mapResource.mapData?.layers ?? []).map((layer) => [layer.id, layer]))
    return buildPlacementEntity(placement, def, this.mapResource, this.layersById, this.registry, {
      // A scene built while a run is on (teleport) must not get editor frames.
      runtime: isWorldAlive(scene),
      world: store?.world,
      ...(def.states?.length && { held: heldViewOf(store) }),
    })
  }
}

/** Whether what state it is in, or where it is, depends on the save record. */
function followsRecord({ components, states }: EntityDefinition): boolean {
  return Boolean(states?.length) || components.some(({ type }) => type === 'carriable')
}
