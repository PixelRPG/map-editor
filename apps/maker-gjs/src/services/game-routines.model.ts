import { type ActionData, findRoutineUsages, type GameProjectData, type MapData } from '@pixelrpg/engine'

import { type UsageOwnerRow, usageOwnerLookup } from './usage-owner.model.ts'

/**
 * The Game page's Routines section as facts: one row per routine with every
 * place that runs it. String-free like `game-flags.model.ts`; the words are
 * `widgets/game/routines-list.ts`'s and `routine-dialog.ts`'s.
 */

/** One call of a routine, with where a tap goes. */
export interface RoutineUsageRow extends UsageOwnerRow {
  /** Unique within its routine (a thing can run one routine twice). */
  readonly key: string
}

/** One routine and the places that run it. */
export interface RoutineRow {
  readonly id: string
  readonly name: string
  readonly note: string
  readonly actions: readonly ActionData[]
  readonly usages: readonly RoutineUsageRow[]
}

export interface RoutinesModelInput {
  readonly project: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'tasks' | 'languages'>
  readonly maps: readonly MapData[]
  /** Ids of library entries that are characters: their tap opens the Cast. */
  readonly characterIds: readonly string[]
}

/** Every routine in project order. */
export function buildRoutineRows(input: RoutinesModelInput): RoutineRow[] {
  const { project, maps } = input
  const usages = findRoutineUsages(project, maps)
  const ownerOf = usageOwnerLookup(input)

  return (project.routines ?? []).map((routine) => ({
    id: routine.id,
    name: routine.name,
    note: routine.note ?? '',
    actions: routine.actions,
    usages: (usages.get(routine.id) ?? []).map((usage) => {
      const owner = ownerOf(usage)
      // An item opens its form here (its own list only names the section); a
      // routine that runs itself is the page already open.
      const link =
        owner.ownerKind === 'item'
          ? { action: 'win.edit-item', target: usage.owner.id }
          : owner.ownerKind === 'routine' && usage.owner.id === routine.id
            ? null
            : owner.link
      const where = `${usage.mapId ?? ''}/${usage.placementId ?? `${usage.owner.kind}:${usage.owner.id}`}`
      return { key: `${where}/${usage.stateIndex ?? ''}/${usage.actionId}`, ...owner, link }
    }),
  }))
}

/**
 * The row an open routine page shows now, or `null` when the page has to go:
 * the routine was removed, or another project took this one's place.
 */
export function openRoutineRow(
  routineId: string,
  project: string | null,
  model: { projectResource?: { path: string } | null; routines: readonly RoutineRow[] } | null,
): RoutineRow | null {
  if (!model || (model.projectResource?.path ?? null) !== project) return null
  return model.routines.find((row) => row.id === routineId) ?? null
}
