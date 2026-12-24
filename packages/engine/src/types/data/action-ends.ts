import { type ActionData, blockBodies, REPEAT_MAX_TIMES } from './ActionData.ts'
import { type RoutineDefinition, routineMayAsk } from './routines.ts'

/** Whether running this routine certainly ends the whole run, see {@link routineEndsIn}. */
export type RoutineEnds = (routineId: string) => boolean

/**
 * Whether nothing behind this step in its list ever runs: it takes the hero to
 * another place, stops, ends the game, or holds nothing but ways that do. Only
 * what is certain counts, whatever the flags, the bag and the player say.
 *
 * It is the lists' side of the sequencer's `end` (`EventActionSystem`).
 */
export function endsRun(action: ActionData, routineEnds: RoutineEnds): boolean {
  switch (action.type) {
    case 'teleport':
      return action.targetMapId !== ''
    case 'stop':
    case 'end-game':
      return true
    case 'if':
      return listEndsRun(action.then, routineEnds) && listEndsRun(action.otherwise ?? [], routineEnds)
    case 'repeat':
      return Math.min(action.times, REPEAT_MAX_TIMES) >= 1 && listEndsRun(action.actions, routineEnds)
    case 'ask':
      return action.options.length > 0 && action.options.every(({ actions }) => listEndsRun(actions, routineEnds))
    case 'call-routine':
      return routineEnds(action.routineId)
    default:
      return false
  }
}

function listEndsRun(list: readonly ActionData[], routineEnds: RoutineEnds): boolean {
  return list.some((action) => endsRun(action, routineEnds))
}

/** The step of `list` that ends the run for the one at `index`, or `undefined` when that one can run. */
export function endBefore(
  list: readonly ActionData[],
  index: number,
  routineEnds: RoutineEnds,
): ActionData | undefined {
  return list.slice(0, index).find((action) => endsRun(action, routineEnds))
}

/**
 * Which calls of a routine certainly end the run. Not those of a routine the
 * sequencer may refuse to run: one that can ask (an answer may not), and one
 * that comes back to itself or calls others that do. Every routine is looked
 * into once, however many call it; ask again after an edit.
 */
export function routineEndsIn(routines: readonly RoutineDefinition[]): RoutineEnds {
  const byId = new Map(routines.map((routine) => [routine.id, routine]))
  const rings = new Map<string, boolean>()
  const comesBack = (id: string): boolean => {
    const known = rings.get(id)
    if (known !== undefined) return known
    // Met again while its own calls are still being followed: that is a ring.
    rings.set(id, true)
    const isRing = callsIn(byId.get(id)?.actions ?? []).some(comesBack)
    rings.set(id, isRing)
    return isRing
  }
  const ends = new Map<string, boolean>()
  const routineEnds = (id: string): boolean => {
    const known = ends.get(id)
    if (known !== undefined) return known
    const routine = byId.get(id)
    const isEnd =
      routine !== undefined &&
      !comesBack(id) &&
      !routineMayAsk(routines, id) &&
      listEndsRun(routine.actions, routineEnds)
    ends.set(id, isEnd)
    return isEnd
  }
  return routineEnds
}

function callsIn(list: readonly ActionData[]): string[] {
  return list.flatMap((action) =>
    action.type === 'call-routine' ? [action.routineId] : blockBodies(action).flatMap(callsIn),
  )
}
