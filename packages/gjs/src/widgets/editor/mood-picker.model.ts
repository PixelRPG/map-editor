// Pure model behind the mood picker: what it offers and how a stored mood is
// read. GTK-free and without gettext, so it can be specced; the row owns the
// words.

import { effectiveGameSystems, type GameProjectData, isMapMood, MAP_MOODS, type MapMood } from '@pixelrpg/engine'

/** The game system that shows moods in a run. */
export const ATMOSPHERE = 'atmosphere'

/** What the picker holds: a mood, or `''` for a place that names none. */
export type MoodChoice = MapMood | ''

/** Whether the game shows moods at all. */
export function moodsOn(project: Pick<GameProjectData, 'gameSystems'> | null | undefined): boolean {
  return !!project && effectiveGameSystems(project).some(({ id }) => id === ATMOSPHERE)
}

/**
 * The entries in their order. "Names none" comes first: on a map that is full
 * light, so `clear` is an entry of its own only for a zone.
 */
export function moodChoices(ofZone: boolean): MoodChoice[] {
  return ['', ...MAP_MOODS.filter((mood) => ofZone || mood !== 'clear')]
}

/** The entry for a stored mood. One this build does not know counts as none, as it does in a run. */
export function moodChoice(stored: unknown, ofZone: boolean): MoodChoice {
  return isMapMood(stored) && (ofZone || stored !== 'clear') ? stored : ''
}

/** What is seen under `choice`: its own mood, else the one of the map, else full light. */
export function moodSeen(choice: MoodChoice, inherited: unknown): MapMood {
  if (choice) return choice
  return isMapMood(inherited) ? inherited : 'clear'
}
