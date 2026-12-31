import type { MissingMap } from '@pixelrpg/engine'

import { type MapWay, mapsApart } from '../maps-apart.ts'
import type { EndFinding } from '../reach/end-finding.ts'
import type { StartTooMany } from '../starts-too-many.ts'
import type { CheckupDoor } from './doors.ts'
import type { CheckupRow } from './row.ts'
import { aMap, CHECKUP_MAX_ROWS_PER_KIND, ifSeveral, type MapNames } from './rows.ts'

/** One map, as much of it as the checkup reads. */
export interface CheckupMap {
  readonly id: string
  readonly name?: string
  /** The sprite sets it is painted with. */
  readonly spriteSetIds?: readonly string[]
}

/** The maps themselves, and whether one gets there. */
export interface MapsInput {
  /** Every LOADED map, in project order. */
  readonly maps?: readonly CheckupMap[]
  readonly startMapId?: string | null
  readonly missingMaps?: readonly MissingMap[]
  readonly doors?: readonly CheckupDoor[]
  /** Every way from map to map, steps as well (`findArrivals`); by default the doors. */
  readonly ways?: readonly MapWay[]
  /** Maps with a second start, which does nothing (`startsTooMany`). */
  readonly startsTooMany?: readonly StartTooMany[]
  /** Maps with a floor and cells that show none (`countGroundHoles`), most of them zero. */
  readonly groundHoles?: Iterable<{ readonly mapId: string; readonly count: number }>
}

export function mapRows(input: MapsInput, names: MapNames, end: EndFinding | null): CheckupRow[] {
  const ways = input.ways ?? (input.doors ?? []).flatMap(({ from, to }) => (to === null ? [] : [{ from, to }]))
  return [
    // A hint: the game runs, only not from where the second one stands.
    ...(input.startsTooMany ?? []).map(
      ({ mapId, placementId }): CheckupRow => ({
        id: `two-starts:${mapId}`,
        fact: { kind: 'two-starts', mapName: names.of(mapId) },
        severity: 'hint',
        link: { action: 'win.focus-placement', target: [mapId, placementId] },
      }),
    ),
    ...holesRow(input, names),
    ...unreachableRows(input, ways, names, end),
    ...apartRows(input, ways, names, end),
  ]
}

/** A hint: a chasm can be meant. */
function holesRow({ groundHoles = [] }: MapsInput, names: MapNames): CheckupRow[] {
  const holed = [...groundHoles].filter(({ count }) => count > 0)
  const [first] = holed
  if (!first) return []
  const link = (mapId: string) => ({ action: 'win.open-scene-by-id', target: mapId })
  const { mapId, count } = first
  return [
    {
      id: 'ground-holes',
      fact: { kind: 'ground-holes', mapName: names.of(mapId), count, others: holed.length - 1 },
      severity: 'hint',
      link: link(mapId),
      ...ifSeveral(holed.map((one) => aMap(names.of(one.mapId), link(one.mapId)))),
    },
  ]
}

/**
 * Not the map itself: "nothing leads here" is a fact about the
 * other maps, and the World view is where that graph is visible.
 */
const inWorld = (mapId: string) => ({ action: 'win.show-in-world', target: mapId })

/**
 * Maps nothing leads into, in project order. The start map is excluded —
 * the hero arrives there without walking through anything, which is the
 * whole point of a start map.
 */
function unreachableRows(
  { maps = [], startMapId }: MapsInput,
  ways: readonly MapWay[],
  names: MapNames,
  end: EndFinding | null,
): CheckupRow[] {
  // A door from a map to ITSELF (a staircase between two floors) does
  // not count: it is no way in from anywhere else. The check is the
  // spec's literal wording — "no door leads to X" — not transitive
  // reachability from the start map, which would report a whole
  // connected region for one missing door and name the wrong map. Such a
  // region has one row of its own (`mapsApart`).
  const reached = new Set(ways.flatMap(({ from, to }) => (to === from ? [] : [to])))
  const unreachable = maps
    .map(({ id }) => id)
    .filter((id) => id !== (startMapId ?? null) && !reached.has(id) && id !== end?.mapId)
  const rows = unreachable.slice(0, CHECKUP_MAX_ROWS_PER_KIND).map(
    (id): CheckupRow => ({
      id: `map-unreachable:${id}`,
      fact: { kind: 'map-unreachable', mapId: id, mapName: names.of(id) },
      severity: 'hint',
      link: inWorld(id),
    }),
  )
  const more = unreachable.slice(CHECKUP_MAX_ROWS_PER_KIND)
  if (more.length === 0) return rows
  const fact = { kind: 'more-unreachable', count: more.length } as const
  const places = more.map((id) => aMap(names.of(id), inWorld(id)))
  return [...rows, { id: 'more-unreachable', fact, severity: 'hint', link: null, places }]
}

/** One row for a whole region: it lacks one door. */
function apartRows(
  { maps = [], startMapId, missingMaps = [] }: MapsInput,
  ways: readonly MapWay[],
  names: MapNames,
  end: EndFinding | null,
): CheckupRow[] {
  // A map that did not open may have that door.
  if (!startMapId || !names.byId.has(startMapId) || missingMaps.length > 0) return []
  const mapIds = maps.map(({ id }) => id)
  return (
    mapsApart(mapIds, ways, startMapId)
      // The end is there, and the row about it says the same.
      .filter((group) => end?.mapId === undefined || !group.includes(end.mapId))
      .map((group) => ({
        id: `maps-apart:${group[0]}`,
        fact: { kind: 'maps-apart', mapName: names.of(group[0]), others: group.length - 1 },
        severity: 'hint',
        link: inWorld(group[0]),
        ...ifSeveral(group.map((id) => aMap(names.of(id), inWorld(id)))),
      }))
  )
}
