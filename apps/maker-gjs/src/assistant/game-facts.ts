import {
  type Condition,
  type EntityDefinition,
  type GameProjectData,
  type MapData,
  presenceCondition,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'
import { roleOf, type ThingRole } from '@pixelrpg/engine/stage'

import { placesOf } from '../services/placed-things.ts'
import { type UsagePlace, usageOwnerLookup } from '../services/usage-owner.model.ts'
import { called } from './game-names.ts'

/** What a game is told from: the project and its maps as they are in the files, nothing of it is played. */
export interface GameFacts {
  readonly data: GameProjectData
  readonly maps: readonly MapData[]
}

/** One thing on a map, as it is there. */
export interface ThingThere {
  readonly map: MapData
  readonly placementId: string
  readonly name: string
  readonly x: number
  readonly y: number
  readonly role: ThingRole
  readonly definition: EntityDefinition
  /** It is there only while this holds. */
  readonly when: Condition | undefined
}

/** All that stands on the maps, map by map. */
export function thingsThere({ data, maps }: GameFacts): ThingThere[] {
  return maps.flatMap((map) =>
    (map.objectPlacements ?? []).flatMap((placement) => {
      const definition = resolvePlacementDefinition(placement, data.entityLibrary ?? [])
      if (!definition) return []
      const { id: placementId, tileX: x, tileY: y } = placement
      const when = presenceCondition(definition.components)
      return { map, placementId, name: definition.name, x, y, role: roleOf(definition, data), definition, when }
    }),
  )
}

/** A map by the name the project has for it. */
export const mapCalled = ({ data }: GameFacts, id: string): string =>
  called(data.maps.find((map) => map.id === id) ?? { id })

/** Says whose data a usage was found in: `Granny in garden, kitchen`, `task "Find the big spoon"`. Each once. */
export function ownersTold({ data, maps }: GameFacts): (usages: readonly UsagePlace[]) => string {
  const ownerOf = usageOwnerLookup({ project: data, maps, characterIds: [] })
  const told = (usage: UsagePlace) => {
    const { ownerKind, ownerName } = ownerOf(usage)
    if (ownerKind !== 'thing') return `${ownerKind} "${ownerName}"`
    const on = usage.mapId === null ? placesOf(usage.owner.id, maps).map(({ mapId }) => mapId) : [usage.mapId]
    return `${ownerName} ${on.length > 0 ? `in ${[...new Set(on)].join(', ')}` : '(on no map)'}`
  }
  return (usages) => [...new Set(usages.map(told))].join('; ')
}
