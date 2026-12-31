import { type ActionData, blockBodies, type ComponentData, type Condition } from '@pixelrpg/engine'

import type { ReachThing } from './reach-world.ts'

/** What decides whether a door lets the hero through. */
export interface LockRules {
  /** Whether a condition of the door can be true. */
  readonly can: (condition: Condition) => boolean
  /** `can` says what is so at this moment, so "otherwise" is no way while it holds. */
  readonly isExact?: boolean
  readonly routines: ReadonlyMap<string, readonly ActionData[]>
}

/** One that names no map leads nowhere, which is another row. */
const leadsOn = ({ type, targetMapId }: ComponentData): boolean =>
  type === 'teleport' && typeof targetMapId === 'string' && targetMapId !== ''

/** Whether the hero goes through it to another place, also when only one of its states does that. */
export const isDoor = ({ base, states }: ReachThing): boolean =>
  base.some(leadsOn) || states.some(({ components }) => components.some(leadsOn))

/**
 * Where `door` takes the hero while each of `active` can be on; nowhere while
 * it is locked. It takes them along behind its list, and a list that ends at
 * "Stop here" keeps them on this side (`TeleportSystem`). A state can put
 * another list in the place of its own, so one that lets them through is enough.
 */
export function waysThrough(door: ReachThing, active: ReachThing['states'], rules: LockRules): ComponentData[] {
  const parts = [door.base, ...active.map(({ components }) => components)]
  const lists = parts.flatMap((components) => components.filter(({ type }) => type === 'actions'))
  const own = door.base.some(({ type }) => type === 'actions') ? [] : [[]]
  const all = [...own, ...lists.map(({ actions }) => (Array.isArray(actions) ? (actions as ActionData[]) : []))]
  const scenes = new Map<string, boolean>()
  return all.every((list) => isStopped(list, rules, scenes)) ? [] : parts.flat().filter(leadsOn)
}

/** A step that may be the way through itself, also within a block or a scene it runs. `seen` are the scenes looked at. */
function takesAway(action: ActionData, routines: LockRules['routines'], seen = new Set<string>()): boolean {
  const isIn = (list: readonly ActionData[] = []) => list.some((inner) => takesAway(inner, routines, seen))
  if (action.type === 'teleport' || action.type === 'end-game') return true
  if (action.type !== 'call-routine') return blockBodies(action).some(isIn)
  if (seen.has(action.routineId)) return false
  seen.add(action.routineId)
  return isIn(routines.get(action.routineId))
}

/**
 * Whether a list surely comes to a "Stop here". In doubt it does not. `scenes`
 * keeps the answer of each scene, or those that run others twice over would
 * be gone through without an end.
 */
function isStopped(list: readonly ActionData[], rules: LockRules, scenes: Map<string, boolean>): boolean {
  const { can, isExact = false, routines } = rules
  const stops = (inner: readonly ActionData[] = []) => isStopped(inner, rules, scenes)
  for (const action of list) {
    if (takesAway(action, routines)) return false
    // The second time it is passed over.
    if (action.once) continue
    switch (action.type) {
      case 'stop':
        return true
      case 'if': {
        const holds = can(action.condition)
        const isShut = (!holds || stops(action.then)) && ((holds && isExact) || stops(action.otherwise))
        if (isShut) return true
        break
      }
      case 'repeat':
        if (action.times >= 1 && stops(action.actions)) return true
        break
      case 'ask':
        if (action.options.length > 0 && action.options.every(({ actions }) => stops(actions))) return true
        break
      case 'call-routine': {
        const { routineId } = action
        if (!scenes.has(routineId)) {
          // The game does not run one that comes back to itself.
          scenes.set(routineId, false)
          scenes.set(routineId, stops(routines.get(routineId)))
        }
        if (scenes.get(routineId)) return true
        break
      }
    }
  }
  return false
}
