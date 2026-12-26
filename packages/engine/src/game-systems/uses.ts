import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { placementOwner, type UsageOwner } from '../format/usage-owner.ts'
import { isLayerDataVisible } from '../services/layer-visibility.ts'
import { type ActionData, rawBlockBodies } from '../types/data/ActionData.ts'
import { conditionLeaves, isCondition } from '../types/data/Condition.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import type { SpriteDataSet } from '../types/data/SpriteDataSet.ts'
import type { GameSystemReads, GameSystemSpec } from './game-system-spec.ts'
import { BUILT_IN_GAME_SYSTEMS, effectiveGameSystems } from './registry.ts'

/** One place in a project that is there for a game system. */
export interface GameSystemUse {
  readonly owner: UsageOwner
  /** The map it is on; `null` for what belongs to the whole project. */
  readonly mapId: string | null
  /** `null` for anything but a thing on a map. */
  readonly placementId: string | null
}

/** Which uses are asked for: also what goes on while the system is off, or only what stops then. */
export type GameSystemUsesOf = 'all' | 'what-stops'

/** Where a system can be used. Sprite sets by id, for what a painted tile says; without them no tile counts. */
export interface GameSystemUsesInput {
  readonly project: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'tasks'>
  readonly maps?: readonly (Pick<MapData, 'id'> &
    Partial<Pick<MapData, 'objectPlacements' | 'layers' | 'zones' | 'mood' | 'music'>>)[]
  readonly spriteSets?: ReadonlyMap<string, { readonly data?: { readonly sprites?: readonly SpriteDataSet[] } }>
}

/**
 * Who uses this game system, once per thing, placement, item, routine, task,
 * map and area. The one answer for Game › Rules, which counts all of them, and
 * for the question before switching off and the Checkup, which are about what
 * stops. What a system looks for is its own to say ({@link GameSystemReads}).
 */
export function gameSystemUses(
  spec: GameSystemSpec,
  input: GameSystemUsesInput,
  of: GameSystemUsesOf = 'all',
): GameSystemUse[] {
  const { project, maps = [], spriteSets } = input
  const reads = of === 'all' ? withAsWell(spec.reads) : spec.reads
  const inThing = thingReader({ ...spec, reads })
  const uses: GameSystemUse[] = []
  const inProject = (kind: UsageOwner['kind'], id: string) =>
    uses.push({ owner: { kind, id }, mapId: null, placementId: null })

  for (const def of project.entityLibrary ?? []) if (inThing(def)) inProject('thing', def.id)
  for (const item of project.items ?? []) {
    if (hasAction(item.use?.actions, reads)) inProject('item', item.id)
  }
  for (const routine of project.routines ?? []) if (hasAction(routine.actions, reads)) inProject('routine', routine.id)
  for (const task of project.tasks ?? []) {
    if (reads.task?.(task) || asks(task.showWhen, reads) || asks(task.doneWhen, reads)) inProject('task', task.id)
  }

  const isTileUsed = tileReader(reads, spriteSets)
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      const def = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      if (def && inThing(def)) uses.push({ owner: placementOwner(placement), mapId: map.id, placementId: placement.id })
    }
    const isPainted =
      isTileUsed !== null &&
      (map.layers ?? []).some((layer) => isLayerDataVisible(layer) && layer.sprites?.some(isTileUsed))
    if (reads.place?.(map) || isPainted) {
      uses.push({ owner: { kind: 'map', id: map.id }, mapId: map.id, placementId: null })
    }
    for (const zone of map.zones ?? []) {
      if (reads.place?.(zone)) uses.push({ owner: { kind: 'area', id: zone.id }, mapId: map.id, placementId: null })
    }
  }
  return uses
}

/** The game systems that are switched off while something in the project uses them, in registry order. */
export function missedGameSystems(
  input: GameSystemUsesInput & { readonly project: Pick<GameProjectData, 'gameSystems'> },
  systems: Record<string, GameSystemSpec> = BUILT_IN_GAME_SYSTEMS,
): { spec: GameSystemSpec; uses: GameSystemUse[] }[] {
  const running = new Set(effectiveGameSystems(input.project, systems).map(({ id }) => id))
  return Object.values(systems)
    .filter(({ id }) => !running.has(id))
    .map((spec) => ({ spec, uses: gameSystemUses(spec, input, 'what-stops') }))
    .filter(({ uses }) => uses.length > 0)
}

function withAsWell(reads: GameSystemReads): GameSystemReads {
  const { component, tile, asWell } = reads
  if (!asWell) return reads
  return {
    ...reads,
    ...(asWell.component && {
      component: (data: ComponentData) => Boolean(component?.(data) || asWell.component?.(data)),
    }),
    ...(asWell.tile && {
      tile: (sprite: Pick<SpriteDataSet, 'solid' | 'tileProperties'>) =>
        Boolean(tile?.(sprite) || asWell.tile?.(sprite)),
    }),
  }
}

/** Whether a thing, in any of its states, has a component or an action of the system. */
function thingReader({ components, reads }: GameSystemSpec): (def: EntityDefinition) => boolean {
  const own = new Set(components.map(({ type }) => type))
  const isUsed = (data: ComponentData) =>
    own.has(data.type) || reads.component?.(data) || (data.type === 'actions' && hasAction(data.actions, reads))
  return ({ components: base, states = [] }) =>
    [base, ...states.map((state) => state.components)].some((list) => list.some(isUsed)) ||
    states.some(({ when }) => asks(when, reads))
}

/** Whether a condition asks about something of the system. */
function asks(condition: unknown, { question }: GameSystemReads): boolean {
  return question !== undefined && isCondition(condition) && conditionLeaves(condition).some(question)
}

/** Whether one of the system's actions, or a question about it, is in `list`, at any depth. Takes a list as read, whatever is in it. */
function hasAction(list: unknown, reads: GameSystemReads): boolean {
  if (!(reads.actions || reads.question) || !Array.isArray(list)) return false
  return (list as (ActionData | null)[]).some(
    (action) =>
      (action && reads.actions?.includes(action.type)) ||
      (action?.type === 'if' && asks(action.condition, reads)) ||
      rawBlockBodies(action).some((body) => hasAction(body, reads)),
  )
}

type PaintedTile = { readonly spriteSetId: string; readonly spriteId: number }

/** Which painted tiles the system reads, or `null` for none. The sheets are asked once, not each tile. */
function tileReader(
  { tile }: GameSystemReads,
  spriteSets: GameSystemUsesInput['spriteSets'],
): ((painted: PaintedTile) => boolean) | null {
  if (!tile || !spriteSets) return null
  const read = new Map(
    [...spriteSets].map(([id, set]) => [
      id,
      new Set((set.data?.sprites ?? []).filter(tile).map((sprite) => sprite.id)),
    ]),
  )
  if (![...read.values()].some((ids) => ids.size > 0)) return null
  return ({ spriteSetId, spriteId }) => read.get(spriteSetId)?.has(spriteId) ?? false
}
