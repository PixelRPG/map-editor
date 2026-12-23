import type { DialogueComponent } from '../components/dialogue.component.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'

/**
 * A dialogue is a list of `show-text` steps, one box per line, so it blocks
 * and locks like one. A line with nothing to say in the language being
 * played is left out: the editor keeps a freshly added blank line in the
 * data so it can be typed into, and an empty box would be a page the
 * player has to dismiss for nothing.
 */
export function dialogueSteps(
  dialogue: DialogueComponent | undefined,
  languages: ProjectLanguages | undefined,
  locale: string | undefined,
): ActionData[] {
  if (!dialogue) return []
  const fallback = effectiveLanguages(languages).default
  const spoken = dialogue.lines
    .map((text, i) => ({ text, i }))
    .filter(({ text }) => resolveText(text, locale ?? fallback, fallback).trim() !== '')
  return spoken.map(({ text, i }) => ({
    id: `dialogue-${i}`,
    type: 'show-text',
    text,
    speaker: dialogue.speaker,
  }))
}
