import type { LocalizedText, ProjectLanguages } from '../types/data/LocalizedText.ts'
import { playedText } from '../types/data/LocalizedText.ts'
import type { EngineEvent, EngineEventMap } from '../types/index.ts'

/** What a text of an event says to somebody who plays in `locale`, as the box shows it. */
export function heard(text: LocalizedText | undefined, locale?: string, languages?: ProjectLanguages): string {
  return playedText(text, languages, locale)
}

/** A question of the game as somebody reads it who plays in English. */
export function heardAsk({ prompt, options, ...rest }: EngineEventMap[EngineEvent.ASK_REQUESTED]) {
  return { ...rest, prompt: heard(prompt), options: options.map(({ id, label }) => ({ id, label: heard(label) })) }
}
