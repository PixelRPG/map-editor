import {
  type EntityDefinition,
  type MapData,
  needsWords,
  resolvePlacementDefinition,
  sameJsonValue,
} from '@pixelrpg/engine'
import type { OwnOnMaps } from '@pixelrpg/gjs'

import { placesOf } from './placed-things.ts'

/**
 * What of `entity` is set for itself on a map, and on which: a change in the
 * Library does not reach it there. Words can move from "Dialogue" to the
 * actions, so somebody who talks on a map talks, wherever the words are.
 */
export function ownOnMaps(entity: EntityDefinition, maps: readonly MapData[]): OwnOnMaps {
  const own = new Map<string, string[]>()
  const add = (type: string, mapName: string): void => {
    const names = own.get(type) ?? []
    if (!names.includes(mapName)) own.set(type, [...names, mapName])
  }
  for (const map of maps) {
    for (const { placement } of placesOf(entity.id, [map])) {
      if (!placement.overrides?.components) continue
      const there = resolvePlacementDefinition(placement, [entity])
      if (!there) continue
      const name = map.name ?? map.id
      for (const component of entity.components) {
        const other = there.components.find(({ type }) => type === component.type)
        if (!sameJsonValue(component, other)) add(component.type, name)
      }
      if (needsWords(entity) && !needsWords(there)) add('dialogue', name)
    }
  }
  return own
}
