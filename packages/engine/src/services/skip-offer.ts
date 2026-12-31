import type { Entity } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { type ActionData, REPEAT_MAX_TIMES } from '../types/data/ActionData.ts'
import { isPerceptualAction, type PerceptualAction, skipPolicyOf } from './skip-policy.ts'

/**
 * How long a scene has held the player before Skip is offered. Long enough
 * that a gate opening or a door sound is over first, short enough that
 * somebody who knows the scene does not look for a way out.
 */
export const SKIP_OFFER_DELAY_MS = 1500

/** The list that can be skipped: it holds the player up, has done so for a while and nobody has asked yet. */
export function skippableRun(entities: Iterable<Entity>): ActionRunComponent | null {
  for (const entity of entities) {
    const run = entity.get(ActionRunComponent)
    if (run?.blocking) return run.skipping || run.elapsedMs < SKIP_OFFER_DELAY_MS ? null : run
  }
  return null
}

/**
 * What lies ahead in a list: something that takes the player's time, the
 * end of what a skip could pass over, or neither.
 */
type Ahead = 'time' | 'end' | 'nothing'

/** Whether the player would sit through this step. A sound, a sign over a head and a walk nobody waits for hold nobody up. */
function takesTime(action: PerceptualAction): boolean {
  switch (action.type) {
    case 'play-sfx':
    case 'show-sign':
      return false
    case 'wait':
      return action.ms > 0
    case 'move-route':
      return action.wait !== false
    case 'show-text':
    case 'camera-look-at':
      return true
  }
}

/**
 * Whether anything after the current step would still take the player's
 * time before the skip ended by itself (a question, a door, the end). It
 * reads the lists, not the game, so a step behind a condition counts.
 */
export function hasTimeAhead(run: ActionRunComponent): boolean {
  const routines = new Map<string, Ahead>()

  const inRoutine = (id: string): Ahead => {
    const known = routines.get(id)
    if (known) return known
    // A routine that comes back to itself adds nothing: the sequencer refuses that call.
    routines.set(id, 'nothing')
    const ahead = inList(run.routines.find((routine) => routine.id === id)?.actions ?? [])
    routines.set(id, ahead)
    return ahead
  }

  const inAction = (action: ActionData): Ahead => {
    if (isPerceptualAction(action)) return takesTime(action) ? 'time' : 'nothing'
    if (skipPolicyOf(action.type) === 'stops-skip') return 'end'
    switch (action.type) {
      case 'teleport':
        return action.targetMapId ? 'end' : 'nothing'
      case 'stop':
      case 'end-game':
        return 'end'
      case 'if': {
        const then = inList(action.then)
        const otherwise = inList(action.otherwise ?? [])
        if (then === 'time' || otherwise === 'time') return 'time'
        return then === 'end' && otherwise === 'end' ? 'end' : 'nothing'
      }
      case 'repeat':
        return Math.min(action.times, REPEAT_MAX_TIMES) >= 1 ? inList(action.actions) : 'nothing'
      case 'call-routine':
        return inRoutine(action.routineId)
      default:
        return 'nothing'
    }
  }

  const inList = (actions: readonly ActionData[], from = 0): Ahead => {
    for (let i = from; i < actions.length; i++) {
      const ahead = inAction(actions[i])
      if (ahead !== 'nothing') return ahead
    }
    return 'nothing'
  }

  for (let i = run.frames.length - 1; i >= 0; i--) {
    const { actions, cursor, repeatLeft } = run.frames[i]
    let ahead = inList(actions, cursor)
    if (ahead === 'nothing' && repeatLeft) ahead = inList(actions)
    if (ahead !== 'nothing') return ahead === 'time'
  }
  return false
}
