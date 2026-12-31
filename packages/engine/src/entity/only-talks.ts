import { type ActionData, blockBodies } from '../types/data/ActionData.ts'

/** Steps after which the game is as it was. A question is none of them: its answer is remembered. */
const ONLY_SAY: ReadonlySet<string> = new Set<ActionData['type']>([
  'show-text',
  'if',
  'repeat',
  'stop',
  'wait',
  'play-sfx',
  'show-sign',
])

/** Whether a list only says something and nothing in the game is another after it, whatever way it goes. */
export function onlyTalks(actions: readonly ActionData[]): boolean {
  return actions.every((step) => ONLY_SAY.has(step.type) && blockBodies(step).every(onlyTalks))
}

/** Whether somebody with a name says something in this step, or in a list inside it. */
export function namesSpeaker(action: ActionData): boolean {
  if (action.type === 'show-text') return Boolean(action.speaker)
  return blockBodies(action).some((list) => list.some(namesSpeaker))
}
