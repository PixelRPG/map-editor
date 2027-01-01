import type { Scene } from 'excalibur'
import { type ActionFrame, ActionRunComponent } from '../components/action-run.component.ts'
import { type ActionData, blockBodies } from '../types/data/ActionData.ts'
import { hasAutoListWaiting } from './auto-list.ts'
import { hasBlockingRun } from './blocking-run.ts'
import { hasDefeatListWaiting } from './defeat-list.ts'
import { isPagedAsk } from './paged-ask.ts'
import { isPlayerBusy } from './player-busy.ts'

/** What nobody does for the player. */
const ENDS: readonly string[] = ['end-game']

/** Whether a text, a question or a list is under way on `scene`, or a list is about to begin. Walks the entities. */
export function isSceneUnderWay(scene: Scene): boolean {
  const { entities } = scene.world
  return isPlayerBusy(scene) || hasAutoListWaiting(scene) || hasBlockingRun(entities) || hasDefeatListWaiting(entities)
}

/**
 * Whether what is under way on `scene` can be brought to its end without anybody there: a question has an answer
 * that means "never mind", and the story does not end. A question in a branch that may not be taken counts, too:
 * which one it is would only be known on the way. With `staysHere` it may not lead to another map either.
 */
export function canEndWithoutThem(scene: Scene, { staysHere = false } = {}): boolean {
  const needsThem = staysHere ? [...ENDS, 'teleport'] : ENDS
  return scene.world.entities.every((entity) => {
    const run = entity.get(ActionRunComponent)
    return (
      !run?.blocking ||
      run.frames.every((frame, index) => isRestFree(frame, run, index === run.frames.length - 1, needsThem))
    )
  })
}

function isRestFree(
  { actions, cursor, repeatLeft }: ActionFrame,
  run: ActionRunComponent,
  isInnermost: boolean,
  needsThem: readonly string[],
): boolean {
  // A question that is open is behind the cursor already.
  const isAsking = isInnermost && run.pending !== null && actions[cursor - 1]?.type === 'ask'
  const rest = repeatLeft ? actions : actions.slice(isAsking ? cursor - 1 : cursor)
  return areFree(rest, run, new Set(), needsThem)
}

function areFree(
  actions: readonly ActionData[],
  run: ActionRunComponent,
  seen: Set<string>,
  needsThem: readonly string[],
): boolean {
  return actions.every((action) => {
    if (needsThem.includes(action.type)) return false
    if (action.type === 'ask') {
      if (isPagedAsk(action)) return true
      const answer = action.options.find(({ id }) => id === action.cancelOptionId)
      return answer !== undefined && areFree(answer.actions, run, seen, needsThem)
    }
    if (action.type !== 'call-routine') return blockBodies(action).every((body) => areFree(body, run, seen, needsThem))
    if (seen.has(action.routineId)) return true
    seen.add(action.routineId)
    return areFree(run.routines.find(({ id }) => id === action.routineId)?.actions ?? [], run, seen, needsThem)
  })
}
