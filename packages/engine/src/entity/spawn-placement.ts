import {
  ActionsComponent,
  Actor,
  BodyComponent,
  ColliderComponent,
  CollisionType,
  type Entity,
  MotionComponent,
  PointerComponent,
} from 'excalibur'
import { EntityStatesComponent, PlacementIdComponent, TileTransformComponent } from '../components/index.ts'
import {
  conditionStateFor,
  EMPTY_HELD,
  EMPTY_WORLD,
  type HeldView,
  type WorldRecord,
} from '../components/game-save-state.component.ts'
import { applyActorDepth } from '../services/actor-depth.ts'
import { tileInRun } from '../services/moved-things.ts'
import { depthMap } from '../services/tile-cover.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isLayerVisible } from '../services/layer-visibility.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE, type LayerData } from '../types/data/LayerData.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import type { ComponentSpecRegistry } from './component-spec.ts'
import { applyPlacementGraphic, type PlacementGraphicOptions } from './placement-graphic.ts'
import { BUILT_IN_COMPONENT_SPECS } from './registry.ts'
import { effectiveComponents, footOffsetOf, matchState } from './state-overlay.ts'
import { validateEntityDefinitionDetailed } from './validate.ts'

/** What {@link buildPlacementEntity} needs beyond the graphic options. */
export interface SpawnOptions extends PlacementGraphicOptions {
  /**
   * The playthrough's world record. A run resolves the thing's active
   * state against it, so the thing is built already overlaid and is never
   * shown looking wrong for a frame. Ignored outside a run.
   */
  world?: WorldRecord
  /** What the session carries (see `heldViewOf`); the empty bag when absent. */
  held?: HeldView
}

/**
 * Build one Excalibur entity from a placement + its resolved definition,
 * by walking the definition's `components[]` through the registry: an
 * `Actor` at the tile centre, always-on `TileTransform` + `PlacementId`,
 * each component instantiated by its spec, the tile-like framed graphic
 * from {@link buildPlacementGraphic} (sprite fitted into the cell, or a
 * type-coloured marker for sprite-less placements), z from the layer's
 * plane, and the layer's visibility flag respected.
 */
export function buildPlacementEntity(
  placement: ObjectPlacement,
  def: EntityDefinition,
  mapResource: MapResource,
  layersById: ReadonlyMap<string, LayerData>,
  registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
  options: SpawnOptions = {},
): Entity {
  const mapData = mapResource.mapData
  const tileWidth = mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const tileHeight = mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE

  const { tileX, tileY } = options.runtime ? tileInRun(placement, def, mapResource, registry, options.world) : placement

  const actor = new Actor({
    name: `${def.editorData?.template ?? 'entity'}:${placement.id}`,
    x: tileX * tileWidth + tileWidth / 2,
    y: tileY * tileHeight + tileHeight / 2,
    width: tileWidth,
    height: tileHeight,
    // Placements are logic + graphics on a tile grid: contact (hostile
    // damage, triggers) is a tile/pixel distance test, never a physics
    // event. A default `Passive` actor would still be scanned against the
    // tilemap's boxes by the broadphase every run frame (2,070 of them on
    // the 256x256 bench map: 25 ms), so the box stays only as geometry; see
    // also `takeOffUnused`.
    collisionType: CollisionType.PreventCollision,
  })
  actor.addComponent(new TileTransformComponent(tileX, tileY, placement.layerId))
  actor.addComponent(new PlacementIdComponent(placement.id, def.id))

  const states = def.states ?? []
  const active =
    options.runtime && states.length > 0
      ? matchState(states, conditionStateFor(options.world ?? EMPTY_WORLD, placement.id, options.held ?? EMPTY_HELD))
      : null
  const components = active ? effectiveComponents(def.components, states, active.id) : def.components
  const shown: EntityDefinition = active ? { ...def, components: [...components] } : def

  const ctx = { placementId: placement.id, tileX, tileY, tileWidth, tileHeight }
  for (const comp of components) {
    const spec = registry[comp.type]
    if (!spec) continue // load-time validation rejects unknowns; defensive here
    const built = spec.build(comp, ctx)
    if (built) {
      for (const c of Array.isArray(built) ? built : [built]) actor.addComponent(c)
    }
  }
  // Conditional states are definition-level, not a component, so the
  // registry walk above never sees them — attach the runtime half here so
  // `StateSystem` can resolve them against the flag store.
  if (states.length > 0) {
    const runtimeStates = new EntityStatesComponent(
      states,
      def.components.map((c) => ({ ...c })),
    )
    runtimeStates.activeStateId = active?.id ?? null
    actor.addComponent(runtimeStates)
  }
  takeOffUnused(
    actor,
    components.some(({ type }) => registry[type]?.moves),
  )
  applyPlacementGraphic(actor, shown, mapResource, registry, options)

  const layer = layersById.get(placement.layerId)
  // Held by its feet, its picture ends above the lower edge of the tile, like the hero's.
  const foot = actor.graphics.anchor.y === 0.5 ? undefined : footOffsetOf(actor)
  applyActorDepth(actor, layer?.plane ?? DEFAULT_LAYER_PLANE, depthMap(mapResource), layer?.elevation ?? 0, foot)
  if (!isLayerVisible(mapResource, placement.layerId)) actor.graphics.isVisible = false

  return actor
}

/**
 * Excalibur computes something for each of these parts in every step of a run,
 * for the lamp at the far end of the map too, and with a thousand things a slow
 * phone gets no further. Nobody asks for them: a thing is clicked, touched and
 * hit by its tile, and only somebody who walks or can be pushed has a speed (`moves` of its specs).
 * A state never changes who that is (`OVERLAYABLE_COMPONENT_TYPES`).
 */
function takeOffUnused(actor: Actor, moves: boolean): void {
  actor.removeComponent(ColliderComponent, true)
  actor.removeComponent(PointerComponent, true)
  actor.removeComponent(ActionsComponent, true)
  if (moves) return
  actor.removeComponent(BodyComponent, true)
  actor.removeComponent(MotionComponent, true)
}

/**
 * Diagnostic warnings for a placement about to spawn, evaluated against
 * its resolved definition (`null` when the `defId` didn't resolve against
 * the entity library, or an inline def was absent). Pure + node-testable;
 * {@link ObjectSpawnSystem} logs the result.
 *
 * Warn-only by design: a leniently-saved draft (a placement whose required
 * fields aren't filled in yet — the save path allows it, see
 * {@link validateEntityDefinitionDetailed}'s `requireComplete`) still spawns
 * best-effort rather than vanishing from a shipped map, but the integrity
 * gap is surfaced instead of staying silent. An unresolved `defId` (the
 * entity it pointed at was deleted) is the only case that can't spawn.
 */
export function placementSpawnWarnings(
  placement: ObjectPlacement,
  def: EntityDefinition | null,
  registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
): string[] {
  if (!def) {
    const ref = placement.defId ? `defId "${placement.defId}"` : 'an inline definition'
    return [`placement "${placement.id}" references ${ref} that did not resolve — not spawned`]
  }
  // `knownRegistry` is the full built-in set, so a component belonging to
  // a switched-OFF game system lands in `dormant` and warns about nothing:
  // it is deliberately inert, not a broken definition.
  const { errors } = validateEntityDefinitionDetailed(def, {
    registry,
    requireComplete: true,
    knownRegistry: BUILT_IN_COMPONENT_SPECS,
  })
  if (errors.length === 0) return []
  return [`placement "${placement.id}" ("${def.id}") has an incomplete definition: ${errors.join('; ')}`]
}
