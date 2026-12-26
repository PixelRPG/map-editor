import { type EntityDefinition, type MapData, resolvePlacementDefinition } from '@pixelrpg/engine'

import { doorTargetOf } from './find-in-game.model.ts'

/** What tells one thing of a long list from the next. String-free; the list owns the words. */
export interface ThingMark {
  /** The maps a door leads to, by name: more than one where the same door stands in many places. */
  readonly leadsTo: readonly string[]
  /** The maps it stands on, by name; only for one that shares its name. */
  readonly standsOn?: readonly string[]
}

const nameKey = ({ name, id }: EntityDefinition): string => (name || id).trim().toLocaleLowerCase()

/** By id, for doors and for things that share their name; all others need no more than the name. */
export function marksOf(things: readonly EntityDefinition[], maps: readonly MapData[]): ReadonlyMap<string, ThingMark> {
  const sharing = Map.groupBy(things, nameKey)
  const nameOf = new Map(maps.map(({ id, name }) => [id, name?.trim() || id]))
  const standsOn = new Map<string, Set<string>>()
  const targets = new Map<string, Set<string>>()
  const add = (to: Map<string, Set<string>>, id: string, mapId: string | null) => {
    const name = nameOf.get(mapId ?? '')
    if (name) to.set(id, (to.get(id) ?? new Set()).add(name))
  }
  const byId = new Map(things.map((thing) => [thing.id, thing]))
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      const thing = byId.get(placement.defId ?? '')
      if (!thing) continue
      add(standsOn, thing.id, map.id)
      const placed = placement.overrides ? resolvePlacementDefinition(placement, [thing]) : thing
      if (placed) add(targets, thing.id, doorTargetOf(placed))
    }
  }
  const marks = new Map<string, ThingMark>()
  for (const thing of things) {
    if (!standsOn.has(thing.id)) add(targets, thing.id, doorTargetOf(thing))
    const leadsTo = [...(targets.get(thing.id) ?? [])]
    const isShared = (sharing.get(nameKey(thing))?.length ?? 0) > 1
    if (isShared) marks.set(thing.id, { leadsTo, standsOn: [...(standsOn.get(thing.id) ?? [])] })
    else if (leadsTo.length > 0) marks.set(thing.id, { leadsTo })
  }
  return marks
}
