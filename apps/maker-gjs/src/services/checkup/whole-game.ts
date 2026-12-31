import type { MissingMap } from '@pixelrpg/engine'

import type { SystemOffButUsed } from '../systems-off-but-used.ts'
import type { CheckupRow } from './row.ts'
import { ifSeveral, type MapNames } from './rows.ts'

/** What is asked of the game as a whole: who the hero is, where it begins, what is switched on. */
export interface WholeGameInput {
  /** `GameProjectData.playerActorId`. */
  readonly playerActorId?: string | null
  /**
   * The ids of the project's characters. Given, a `playerActorId` that
   * resolves to none of them reads as "no hero" — which is what it is.
   */
  readonly characterIds?: Iterable<string>
  /** `GameProjectData.startup.initialMapId`. */
  readonly startMapId?: string | null
  /** The maps whose file could not be read (`GameProjectResource.missingMaps`). */
  readonly missingMaps?: readonly MissingMap[]
  /** `true` when the project's own text colours are hard to read on its windows (`SkinCheck`). */
  readonly hardToRead?: boolean
  /** `true` when bridges of the starter's sheet are still walls here (`oldBridges`). */
  readonly oldBridges?: boolean
  /** What is switched off although the project uses it (`systemsOffButUsed`). */
  readonly systemsOff?: readonly SystemOffButUsed[]
  /** The game's languages, each with its count of missing texts. */
  readonly languages?: Iterable<{ readonly code: string; readonly label: string; readonly missing: number }>
}

export function wholeGameRows(input: WholeGameInput, names: MapNames): CheckupRow[] {
  const rows = [...heroRow(input), ...startMapRow(input, names)]
  if (input.hardToRead) {
    rows.push({ id: 'hard-to-read', fact: { kind: 'hard-to-read' }, severity: 'problem', link: null })
  }
  if (input.oldBridges) {
    rows.push({ id: 'old-bridges', fact: { kind: 'old-bridges' }, severity: 'hint', link: null })
  }
  // A hint: the game runs, and somebody can try it out without fighting. But
  // never "Ready to play": the key only the guard has is out of reach then.
  for (const { link, users, ...off } of input.systemsOff ?? []) {
    const fact = { kind: 'system-off', ...off } as const
    rows.push({ id: `system-off:${off.systemId}`, fact, severity: 'hint', link, ...ifSeveral(users) })
  }
  // A hint: the words of another language show instead.
  for (const { code, label, missing: count } of input.languages ?? []) {
    if (count === 0) continue
    const fact = { kind: 'texts-missing', code, label, count } as const
    rows.push({ id: `texts-missing:${code}`, fact, severity: 'hint', link: null })
  }
  return rows
}

function heroRow({ playerActorId, characterIds }: WholeGameInput): CheckupRow[] {
  const ids = characterIds ? [...characterIds] : null
  // Without a character list the id is taken at its word: the store
  // clears `playerActorId` when the hero is deleted, so a dangling one
  // only happens to hand-edited project files.
  if (playerActorId && (ids === null || ids.includes(playerActorId))) return []
  return [
    {
      id: 'no-hero',
      fact: { kind: 'no-hero', characterCount: ids?.length ?? 0 },
      severity: 'problem',
      // Both wordings end in the same place: the Characters gallery is
      // where a hero is either picked or made.
      link: { action: 'win.library-chip', target: 'characters' },
    },
  ]
}

function startMapRow({ startMapId, missingMaps = [] }: WholeGameInput, { byId }: MapNames): CheckupRow[] {
  // Choosing another map would not help while its file is gone: the right one is back when that is.
  const isKnown = (id: string) => byId.has(id) || missingMaps.some(({ mapId }) => mapId === id)
  if (startMapId && isKnown(startMapId)) return []
  return [
    {
      id: 'no-start-map',
      fact: { kind: 'no-start-map', mapCount: byId.size },
      severity: 'problem',
      // With no map at all the fix is to make one; otherwise the Start
      // group right below answers it, so the row has no action of its
      // own and the page opens its own picker.
      link: byId.size === 0 ? { action: 'win.new-map', target: null } : null,
    },
  ]
}
