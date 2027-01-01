import {
  type HouseThatGoes,
  isInArea,
  type MapData,
  type MapResource,
  type ObjectPlacement,
  partsOfHouses,
  type PieceArea,
  resolvePlacementDefinition,
  type ZoneData,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import { thingsNeeded } from '../../services/needed-things.ts'
import { putAreas } from './areas.ts'
import { noteLeftBehind } from './doors.ts'
import { wordsOf } from './talk.ts'
import type { Work } from './work.ts'

/** A house that is gone from a map, or the walls of one. */
export interface GoneHouse extends HouseThatGoes {
  /** What it is called, where it is a picture with a name. */
  readonly name?: string
}

interface Onto {
  readonly map: MapData
  /** The same map, as it can be asked. */
  readonly resource: MapResource
  readonly work: Work
}

/** What stays although its house goes. */
interface Staying {
  /** The ids of what came with another one. */
  readonly own?: ReadonlySet<string>
  readonly zones?: readonly ZoneData[]
  /** The houses that come: one in the very place of another only looks different. */
  readonly laid?: readonly PieceArea[]
  /** The tiles on which these have a door, as "x,y". */
  readonly doorways?: ReadonlySet<string>
}

/** What is a part of the houses that went goes with them, and the answer says what went and what stays. */
export function takeAlong(gone: readonly GoneHouse[], { map, resource, work }: Onto, staying: Staying = {}): void {
  const { draft } = work.names
  const { own, zones = [], laid = [], doorways = new Set() } = staying
  const needed = () => thingsNeeded(draft.data, draft.maps)
  const library = draft.data.entityLibrary ?? []
  const all = partsOfHouses(resource, library, gone, needed, own)
  const same = gone.filter(({ area }) => laid.some((one) => isSameArea(one, area)))
  const unchanged = partsOfHouses(resource, library, same, () => new Set())
  const isUnchanged = ({ id }: ObjectPlacement) => unchanged.things.some((one) => one.id === id)
  const isHere = (thing: ObjectPlacement) =>
    all.doors.includes(thing) ? doorways.has(`${thing.tileX},${thing.tileY}`) : isUnchanged(thing)
  const things = all.things.filter((thing) => !isHere(thing))
  const ids = new Set(things.map(({ id }) => id))
  if (ids.size > 0) map.objectPlacements = map.objectPlacements?.filter(({ id }) => !ids.has(id))
  const areas = all.zones.filter((zone) => !zones.includes(zone) && !unchanged.zones.includes(zone))
  if (areas.length > 0) putAreas(map, map.zones?.filter((zone) => !areas.includes(zone)) ?? [])
  draft.wentAlong.push(...ids)
  const kept = all.kept.filter((thing) => !isUnchanged(thing))
  tell(things, kept, gone, { map, resource, work })
}

/** What led somewhere or said something is told by itself, for somebody may want it again; the rest is counted. */
function tell(
  went: readonly ObjectPlacement[],
  kept: readonly ObjectPlacement[],
  gone: readonly GoneHouse[],
  { map, work }: Onto,
): void {
  const { draft } = work.names
  const { notes, data } = draft
  const houseOf = ({ tileX: x, tileY: y }: ObjectPlacement) =>
    gone.find(({ area }) => isInArea(area, { x, y }))?.name ?? 'its building'
  const silent: { readonly name: string; readonly house: string }[] = []
  for (const placement of went) {
    const thing = resolvePlacementDefinition(placement, data.entityLibrary ?? [])
    if (!thing) continue
    const { targetMapId, targetTileX: x, targetTileY: y } = readDoorTeleport(thing.components) ?? {}
    const said = wordsOf(thing, work.names)
    const house = houseOf(placement)
    if (!said && !thing.components.some(({ type }) => type === 'teleport')) {
      silent.push({ name: thing.name, house })
      continue
    }
    const lost = [targetMapId && ` It led to ${targetMapId} ${x},${y}.`, said && ` It said: ${said}.`]
    const at = `${placement.tileX},${placement.tileY}`
    notes.push(`"${thing.name}" at ${at} went with ${house}.${lost.filter(Boolean).join('')}`)
    noteLeftBehind({ mapId: map.id, placement }, draft)
  }
  for (const [house, some] of Map.groupBy(silent, (one) => one.house)) {
    const names = [...Map.groupBy(some, ({ name }) => name)].map(([name, { length }]) =>
      length > 1 ? `${name} (${length})` : name,
    )
    notes.push(`${names.join(', ')} went with ${house}.`)
  }
  for (const placement of kept) {
    const name = resolvePlacementDefinition(placement, data.entityLibrary ?? [])?.name
    notes.push(`"${name}" at ${placement.tileX},${placement.tileY} stays: something else in the game needs it.`)
  }
}

const isSameArea = (a: PieceArea, b: PieceArea): boolean =>
  a.x === b.x && a.y === b.y && a.columns === b.columns && a.rows === b.rows
