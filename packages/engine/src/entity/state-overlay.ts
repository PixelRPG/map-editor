import { Actor, type Component, type ComponentCtor, type Entity } from 'excalibur'
import { applyActorDepth } from '../services/actor-depth.ts'
import type { DepthMap } from '../services/tile-cover.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { type ConditionState, evaluateCondition } from '../types/data/Condition.ts'
import type { ComponentData, EntityDefinition, EntityState } from '../types/data/index.ts'
import type { LayerPlane } from '../types/data/LayerData.ts'
import type { ComponentSpecRegistry, SpawnContext } from './component-spec.ts'
import { mergePlacementComponents } from './data-access.ts'
import { applyPlacementGraphic } from './placement-graphic.ts'

/**
 * The component types a state may change while the game runs. The one
 * list the rebuild ({@link applyOverlay}) and `validateStateOverlay`
 * both read, so the author-facing warning can never claim a different
 * set than the engine applies. Design: `docs/concepts/state-overlays.md`.
 */
export const OVERLAYABLE_COMPONENT_TYPES: ReadonlySet<string> = new Set(['actions', 'visual', 'collision'])

/** The part of a state's components the runtime applies; the rest stays inert. */
function overlayComponents(state: EntityState): ComponentData[] {
  return state.components.filter((c) => OVERLAYABLE_COMPONENT_TYPES.has(c.type))
}

/** The first state whose condition holds, or `null` for the base composition. */
export function matchState(states: readonly EntityState[], view: ConditionState): EntityState | null {
  return states.find((state) => evaluateCondition(state.when, view)) ?? null
}

/**
 * What a thing is made of while `activeStateId` is active: the base
 * components with that state's overlay merged on, wholesale per type —
 * the same function placements use for their overrides. `null` is the
 * base itself, which is how a revert rebuilds from the definition rather
 * than from a snapshot.
 */
export function effectiveComponents(
  base: readonly ComponentData[],
  states: readonly EntityState[],
  activeStateId: string | null,
): ComponentData[] {
  const active = activeStateId === null ? undefined : states.find((s) => s.id === activeStateId)
  return mergePlacementComponents(base, active ? overlayComponents(active) : undefined)
}

/** Everything a rebuild needs that the entity itself does not carry. */
export interface OverlayContext {
  readonly registry: ComponentSpecRegistry
  /** Absent in a headless rig: components are rebuilt, the picture is not. */
  readonly mapResource: MapResource | null
  readonly spawn: SpawnContext
  readonly plane: LayerPlane
  readonly elevation: number
  readonly map: DepthMap
  /** Whether the picture is the run's (no editor chrome) or the editor's. */
  readonly runtime: boolean
}

/**
 * Rebuild a live entity from `prev` to `next` effective components.
 *
 * Only the types whose data differs are touched. For each, the components
 * that type's spec built are removed and rebuilt, so everything a system
 * attached at runtime (`TriggerFiredComponent`, `EntityStatesComponent`,
 * `ActionRunComponent`, …) survives by construction. The entity keeps its
 * identity. A `visual` change rebuilds the picture and re-runs the depth
 * rule with the foot of the new picture.
 *
 * @returns the types that changed.
 */
export function applyOverlay(
  entity: Entity,
  next: readonly ComponentData[],
  prev: readonly ComponentData[],
  ctx: OverlayContext,
): string[] {
  const before = new Map(prev.map((c) => [c.type, c]))
  const after = new Map(next.map((c) => [c.type, c]))
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
    (type) =>
      OVERLAYABLE_COMPONENT_TYPES.has(type) && JSON.stringify(before.get(type)) !== JSON.stringify(after.get(type)),
  )

  for (const type of changed) {
    const spec = ctx.registry[type]
    if (!spec) continue
    const old = before.get(type)
    if (old) {
      for (const c of asList(spec.build(old, ctx.spawn))) {
        const ctor = c.constructor as ComponentCtor<Component>
        if (entity.has(ctor)) entity.removeComponent(ctor, true)
      }
    }
    const fresh = after.get(type)
    if (fresh) for (const c of asList(spec.build(fresh, ctx.spawn))) entity.addComponent(c)
  }

  const isRedrawn = changed.includes('visual')
  // What no longer blocks the way is walked over, and lies below the hero then.
  if ((isRedrawn || changed.includes('collision')) && entity instanceof Actor && ctx.mapResource) {
    if (isRedrawn)
      applyPlacementGraphic(entity, definitionOf(next), ctx.mapResource, ctx.registry, { runtime: ctx.runtime })
    applyActorDepth(entity, ctx.plane, ctx.map, ctx.elevation, footOffsetOf(entity))
  }
  return changed
}

/** Distance from an actor's position to the bottom edge of the picture it shows. */
export function footOffsetOf(actor: Actor): number {
  const height = actor.graphics.current?.height ?? 0
  return height > 0 ? height * (1 - actor.graphics.anchor.y) : actor.height / 2
}

/** A definition shell around a composition, for the graphic builder that reads `components` only. */
export function definitionOf(components: readonly ComponentData[]): EntityDefinition {
  return { id: '', name: '', components: components.map((c) => ({ ...c })) }
}

function asList<T>(built: T | T[] | null): T[] {
  if (built === null) return []
  return Array.isArray(built) ? built : [built]
}
