import {
  type ActionData,
  blockBodies,
  type ComponentData,
  conditionLeaves,
  effectiveComponentRegistry,
  effectiveComponents,
  type GameProjectData,
  isCondition,
  isPersonCondition,
  type MapData,
  presenceCondition,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import type { CheckupRow } from './game-checkup.model.ts'

/** A thing whose list starts by itself and sends the hero to the map it is on. */
export interface SelfTeleport {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
  /** It happens whichever way the list goes, so the game never gets on. */
  readonly certain: boolean
}

/**
 * How a list can end: the hero goes to this map again (`home`), leaves or the
 * run stops (`gone`), or the next action follows (`on`).
 */
type End = 'home' | 'gone' | 'on'

interface Walk {
  readonly mapId: string
  readonly placementId: string
  readonly maps: ReadonlySet<string>
  readonly routines: ReadonlyMap<string, readonly ActionData[]>
  /** Flags and items the list writes somewhere, and which conditions about people and answers it can turn. */
  readonly written: ReadonlySet<string>
}

/**
 * Everything on a map that would start again each time it has run: every
 * arrival is a new visit, so `once` does not stop it.
 */
export function selfTeleports(
  project: Pick<GameProjectData, 'entityLibrary' | 'gameSystems' | 'routines'>,
  maps: Iterable<MapData>,
): SelfTeleport[] {
  const registry = effectiveComponentRegistry(project)
  const library = project.entityLibrary ?? []
  const routines = new Map((project.routines ?? []).map(({ id, actions }) => [id, actions]))
  const all = [...maps]
  const ids = new Set(all.map(({ id }) => id))
  return all.flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) => {
      const definition = resolvePlacementDefinition(placement, library)
      if (!definition) return []
      const states = definition.states ?? []
      // What the thing is at first, then what each of its states makes of it.
      const variants = [null, ...states.map(({ id }) => id)].map((stateId) => {
        const components = effectiveComponents(definition.components, states, stateId).filter(
          ({ type }) => type in registry,
        )
        const list = startingList(components)
        const written = writtenBy(list, routines)
        if (components.some(({ type }) => type === 'dialogue')) written.add('talked-to')
        return {
          written,
          ends: run(list, { mapId, placementId: placement.id, maps: ids, routines, written }, new Set()),
        }
      })
      const loops = variants.map(({ ends }) => ends.has('home'))
      if (!loops.includes(true)) return []
      // It is only there now and then, and the list itself ends that.
      const presence = presenceCondition(definition.components)
      if (presence && variants.some(({ written }) => reads(presence, written))) return []
      const [base] = variants
      // The list switches the thing into a state that does not loop.
      const stopsItself = states.some((state, i) => !loops[i + 1] && reads(state.when, base.written))
      if (loops[0] && stopsItself) return []
      const certain = !presence && variants.every(({ ends }) => ends.size === 1 && ends.has('home'))
      return [{ mapId, placementId: placement.id, name: definition.name, certain }]
    }),
  )
}

/** The Checkup's rows: a problem where it always happens, else a hint. Each leads to the thing. */
export function selfTeleportRows(
  found: Iterable<SelfTeleport> = [],
  mapNames: ReadonlyMap<string, string>,
): CheckupRow[] {
  return [...found].map(({ mapId, placementId, name, certain }) => ({
    id: `round-and-round:${mapId}:${placementId}`,
    fact: { kind: 'round-and-round', name, mapName: mapNames.get(mapId) ?? mapId, certain },
    severity: certain ? 'problem' : 'hint',
    link: { action: 'win.focus-placement', target: [mapId, placementId] },
  }))
}

/** What runs on arriving: the actions, then the door the thing also is. */
function startingList(components: readonly ComponentData[]): ActionData[] {
  const of = (type: string) =>
    components.find((component) => component.type === type) as Record<string, unknown> | undefined
  if (of('trigger')?.on !== 'auto') return []
  const actions = (of('actions')?.actions ?? []) as ActionData[]
  const door = of('teleport')
  if (!door?.targetMapId) return actions
  return [...actions, { ...door, id: '', type: 'teleport' } as ActionData]
}

function run(list: readonly ActionData[], walk: Walk, calling: ReadonlySet<string>): Set<End> {
  const ends = new Set<End>(['on'])
  for (const action of list) {
    if (!ends.delete('on')) break
    for (const end of step(action, walk, calling)) ends.add(end)
  }
  return ends
}

function step(action: ActionData, walk: Walk, calling: ReadonlySet<string>): Set<End> {
  switch (action.type) {
    case 'teleport':
      // Nobody picked a map yet: the step is passed over. It is gone: the list ends and nobody moves.
      if (!action.targetMapId) return new Set(['on'])
      return new Set([action.targetMapId === walk.mapId && walk.maps.has(walk.mapId) ? 'home' : 'gone'])
    case 'stop':
    case 'end-game':
      return new Set(['gone'])
    case 'go-away':
      // What follows still happens, but nobody is there to start it again.
      return new Set([action.target === 'this' || action.targetPlacementId === walk.placementId ? 'gone' : 'on'])
    case 'repeat':
      return action.times > 0 ? run(action.actions, walk, calling) : new Set(['on'])
    case 'ask':
      return union(action.options.map((option) => run(option.actions, walk, calling)))
    case 'call-routine': {
      const actions = walk.routines.get(action.routineId)
      if (!actions || calling.has(action.routineId)) return new Set(['on'])
      return run(actions, walk, new Set([...calling, action.routineId]))
    }
    case 'if': {
      const otherwise = run(action.otherwise ?? [], walk, calling)
      // A question still to be filled in never holds.
      if (!isCondition(action.condition)) return otherwise
      const then = run(action.then, walk, calling)
      const ends = union([then, otherwise])
      // The list changes what is asked here, so the next time can go another way.
      const sameEitherWay = [then, otherwise].every((branch) => branch.size === 1 && branch.has('home'))
      if (!sameEitherWay && reads(action.condition, walk.written) && ends.delete('home')) ends.add('gone')
      return ends
    }
    default:
      return new Set(['on'])
  }
}

function union(sets: readonly Set<End>[]): Set<End> {
  return new Set(sets.flatMap((set) => [...set]))
}

function reads(condition: unknown, written: ReadonlySet<string>): boolean {
  if (!isCondition(condition)) return false
  return conditionLeaves(condition).some((leaf) => {
    if (isPersonCondition(leaf)) return written.has(leaf.type)
    if ('askId' in leaf) return written.has('answered')
    if ('atLeast' in leaf) return false
    if ('amount' in leaf) return written.has('gold')
    // Whatever the list does may finish a task.
    if ('taskId' in leaf) return written.size > 0
    return written.has('itemId' in leaf ? leaf.itemId : leaf.flag)
  })
}

/** The flags and items `list` and the routines it calls write. */
function writtenBy(list: readonly ActionData[], routines: Walk['routines']): Set<string> {
  const written = new Set<string>()
  const called = new Set<string>()
  const visit = (actions: readonly ActionData[]): void => {
    for (const action of actions) {
      if (action.type === 'set-flag' || action.type === 'change-counter') written.add(action.flag)
      if (action.type === 'give-item' || action.type === 'take-item') written.add(action.itemId)
      if (action.type === 'change-gold') written.add('gold')
      if (action.type === 'friend-join' || action.type === 'friend-leave') written.add('comes-along')
      if (action.type === 'show-text' || action.type === 'ask') written.add('talked-to')
      if (action.type === 'ask') written.add('answered')
      if (action.type === 'call-routine' && !called.has(action.routineId)) {
        called.add(action.routineId)
        visit(routines.get(action.routineId) ?? [])
      }
      for (const body of blockBodies(action)) visit(body)
    }
  }
  visit(list)
  return written
}
