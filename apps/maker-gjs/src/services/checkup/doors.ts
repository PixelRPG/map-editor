import type { MissingMap } from '@pixelrpg/engine'

import type { ArrivalInWall } from '../arrivals-in-walls.ts'
import type { EndFinding } from '../reach/end-finding.ts'
import { type SelfTeleport, selfTeleportRows } from '../self-teleports.ts'
import type { UsageOwnerRow } from '../usage-owner.model.ts'
import { type WalledIn, walledInRows } from '../walled-in.ts'
import type { CheckupRow } from './row.ts'
import { CHECKUP_MAX_ROWS_PER_KIND, ifSeveral, type MapNames, ownersRow } from './rows.ts'

/**
 * One door, in the shape `collectAtlasTeleports` emits: `to: null` is
 * the "goes nowhere" signal (a door with no `targetMapId`, or one
 * naming a map this project does not have).
 */
export interface CheckupDoor {
  readonly from: string
  readonly to: string | null
  readonly placementId: string
  readonly label?: string
  /** The map it names although that one is not open. */
  readonly wants?: string
}

/** Doors and gates, and where they lead. */
export interface DoorsInput {
  /** Every door in the loaded maps. */
  readonly doors?: readonly CheckupDoor[]
  readonly missingMaps?: readonly MissingMap[]
  /** Doors that put the hero into a wall (`arrivalsInWalls`). */
  readonly arrivalsInWalls?: readonly ArrivalInWall[]
  /** Whatever leads beyond the edge of a map (`leadBeyond`). */
  readonly leadBeyond?: readonly UsageOwnerRow[]
  /** Gates and doors with walls in the hero's way (`walledIn`). */
  readonly walledIn?: readonly WalledIn[]
  /** Who sends the hero to the own map again and again (`selfTeleports`). */
  readonly selfTeleports?: Iterable<SelfTeleport>
}

export function doorRows(input: DoorsInput, names: MapNames, end: EndFinding | null): CheckupRow[] {
  const isTold = ({ mapId, placementId }: WalledIn) =>
    mapId === end?.place?.mapId && placementId === end.place.placementId
  return [
    ...nowhereRows(input, names),
    ...ownersRow('leads-beyond', input.leadBeyond, 'problem'),
    ...arrivalRows(input.arrivalsInWalls ?? [], names),
    ...walledInRows(
      input.walledIn?.filter((one) => !isTold(one)),
      names.byId,
    ),
    ...selfTeleportRows(input.selfTeleports, names.byId),
  ]
}

function nowhereRows({ doors = [], missingMaps = [] }: DoorsInput, names: MapNames): CheckupRow[] {
  const missing = new Set(missingMaps.map(({ mapId }) => mapId))
  // One to a map whose file did not open is right again when that does.
  const dangling = doors.filter(({ to, wants }) => to === null && !(wants !== undefined && missing.has(wants)))
  const rows = dangling.slice(0, CHECKUP_MAX_ROWS_PER_KIND).map(
    ({ from, placementId, label }): CheckupRow => ({
      id: `door-goes-nowhere:${from}:${placementId}`,
      fact: {
        kind: 'door-goes-nowhere',
        mapId: from,
        mapName: names.of(from),
        placementId,
        doorLabel: label?.trim() ?? '',
      },
      severity: 'problem',
      link: { action: 'win.focus-placement', target: [from, placementId] },
    }),
  )
  const more = dangling.slice(CHECKUP_MAX_ROWS_PER_KIND)
  if (more.length === 0) return rows
  // `ownerName` stays empty for a door without a name: the words for it are the widget's.
  const places = more.map(({ from, placementId, label }) =>
    names.place({ mapId: from, placementId, name: label?.trim() ?? '' }),
  )
  const fact = { kind: 'more-doors', count: more.length } as const
  return [...rows, { id: 'more-doors', fact, severity: 'problem', link: null, places }]
}

function arrivalRows(arrivals: readonly ArrivalInWall[], names: MapNames): CheckupRow[] {
  return [true, false].flatMap((isForEver): CheckupRow[] => {
    const inWalls = arrivals.filter((door) => door.isForEver === isForEver).map(names.place)
    const [first] = inWalls
    if (!first) return []
    const { ownerName: name, mapName, link } = first
    return [
      {
        id: isForEver ? 'arrives-in-wall' : 'arrives-in-wall-for-now',
        fact: { kind: 'arrives-in-wall', name, mapName: mapName ?? '', others: inWalls.length - 1, isForEver },
        severity: isForEver ? 'problem' : 'hint',
        link,
        ...ifSeveral(inWalls),
      },
    ]
  })
}
