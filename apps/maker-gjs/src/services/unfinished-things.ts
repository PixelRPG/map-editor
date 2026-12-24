import type { EntityDefinition, GameProjectData } from '@pixelrpg/engine'

/**
 * The things with a step, a shop line or a pickup where something is still to
 * be chosen. They are saved as they are, and a run skips that part, so the
 * Checkup has to say it.
 */
export function unfinishedThings(project: Pick<GameProjectData, 'entityLibrary'> | null): EntityDefinition[] {
  return (project?.entityLibrary ?? []).filter(({ components, states = [] }) =>
    [components, ...states.map((state) => state.components)]
      .flat()
      .some((component) => LISTED.has(component.type) && hasOpenChoice(component)),
  )
}

/** A door is not here: each one on a map has a row of its own. */
const LISTED = new Set(['shop', 'item', 'actions'])

/** The keys that hold what a picker chose. */
const CHOICES = new Set(['itemId', 'routineId', 'targetMapId', 'sound', 'flag'])

function hasOpenChoice(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([key, inner]) => (inner === '' ? CHOICES.has(key) : hasOpenChoice(inner)))
}
