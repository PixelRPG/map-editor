import { EngineEvent } from '../types/index.ts'
import type { Said } from './what-crosses.ts'

/** What a word leaves on the screen until another one takes it away. */
const OPENS: ReadonlySet<EngineEvent> = new Set([EngineEvent.SHOW_TEXT_REQUESTED, EngineEvent.ASK_REQUESTED])
const CLOSES: ReadonlySet<EngineEvent> = new Set([EngineEvent.DIALOGUE_CLOSED, EngineEvent.ASK_ANSWERED])
const ENDS: ReadonlySet<EngineEvent> = new Set([EngineEvent.GAME_OVER, EngineEvent.ENDING_REACHED])

/**
 * What is open on the screen after `said`: the text, the question or the end,
 * as it was said. Made of the words themselves and not of what a system
 * has on the screen, so for somebody who comes in between two words
 * everything before is in here and everything after comes as a word: nothing twice and nothing not at all.
 */
export function openAfter(open: readonly Said[], said: Said): readonly Said[] {
  const [type] = said
  // Nothing happens any more in a run that is over.
  if (open.some(([before]) => ENDS.has(before))) return open
  if (OPENS.has(type) || ENDS.has(type)) return [said]
  return CLOSES.has(type) ? [] : open
}
