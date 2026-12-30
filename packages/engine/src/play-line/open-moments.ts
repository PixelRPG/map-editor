import type { Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { EngineEvent } from '../types/index.ts'
import { type EngineBus, isSaidOn } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import { crosses, type Said } from './what-crosses.ts'

/** What a word leaves on the screen until another one takes it away. */
const OPENS: ReadonlySet<EngineEvent> = new Set([EngineEvent.SHOW_TEXT_REQUESTED, EngineEvent.ASK_REQUESTED])
const CLOSES: ReadonlySet<EngineEvent> = new Set([EngineEvent.DIALOGUE_CLOSED, EngineEvent.ASK_ANSWERED])
const ENDS: ReadonlySet<EngineEvent> = new Set([EngineEvent.GAME_OVER, EngineEvent.ENDING_REACHED])

const CHANGES: ReadonlySet<string> = new Set([...OPENS, ...CLOSES, ...ENDS])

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

/** What the run in `scene` remembers: another object for every scene of a run, `null` while there is none. */
export function runIn(scene: Scene | undefined): GameSaveStateComponent | null {
  return scene && isRuntimeModeActive(scene) ? SessionState.get(scene, GameSaveStateComponent) : null
}

/**
 * Hears what is said from the beginning of a run on, also while nobody looks on:
 * the first one who comes may come in the middle of a talk.
 */
export class OpenMoments {
  private open: readonly Said[] = []
  private run: GameSaveStateComponent | null = null

  constructor(
    events: EngineBus,
    private readonly scene: () => Scene | undefined,
  ) {
    this.stop = events.hearAll((type, event, from) => {
      // Only of the map whose run is told: a text on another one is not open here.
      if (!CHANGES.has(type) || !isSaidOn(this.scene(), from)) return
      const said = [type, event] as unknown as Said
      if (crosses(said[0], said[1] as never)) this.open = openAfter(this.now(), said)
    })
  }

  /** Stop hearing. */
  readonly stop: () => void

  /** What is open now. Whatever the scene before had open is gone with it. */
  now(): readonly Said[] {
    const run = runIn(this.scene())
    if (run !== this.run) {
      this.run = run
      this.open = []
    }
    return this.open
  }
}
