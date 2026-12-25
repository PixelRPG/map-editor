import type { EntityDefinition, LocalizedText } from '../types/data/index.ts'
import { textPlaces } from './project-texts.ts'
import { withTextAt } from './write-text.ts'

/** `speaker` with `name` wherever it says exactly `before`, or the very same `speaker`. */
export function speakerNamed(speaker: LocalizedText, before: string, name: string): LocalizedText {
  if (typeof speaker === 'string') return speaker === before ? name : speaker
  if (!Object.values(speaker).includes(before)) return speaker
  return Object.fromEntries(Object.entries(speaker).map(([code, own]) => [code, own === before ? name : own]))
}

/**
 * `def` called `name`. Where it speaks under its old name it speaks under the
 * new one from now on, in its lines, its actions and its states. A speaker
 * somebody wrote differently ("???", "Voice") is meant that way and stays.
 */
export function renamedThing(def: EntityDefinition, name: string): EntityDefinition {
  const before = def.name
  const renamed = { ...def, name }
  if (before === '' || name === '' || before === name) return renamed
  return textPlaces({ entityLibrary: [def] } as Parameters<typeof textPlaces>[0]).reduce((now, { path, text }) => {
    if (path.at(-1) !== 'speaker') return now
    const speaker = speakerNamed(text, before, name)
    return speaker === text ? now : (withTextAt(now, path, speaker) ?? now)
  }, renamed)
}
