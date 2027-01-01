import { type NamedBuilding, namedBuildingsOf, type SpriteSetData, type SpriteSetResource } from '@pixelrpg/engine'

import { READY_MADE_SHEET } from './starter-cells.ts'
import { ownCopyOf } from './starter-names.ts'

const planned = new WeakMap<SpriteSetData, readonly NamedBuilding[]>()

/** What one pulls to any size in the maker: the buildings of `set`, also those an older game's copy of the starter's sheet borrows. */
export function plansOf(set: Pick<SpriteSetResource, 'data' | 'path'>): readonly NamedBuilding[] {
  let all = planned.get(set.data)
  if (!all) {
    all = namedBuildingsOf(ownCopyOf(READY_MADE_SHEET, set) ?? set.data)
    planned.set(set.data, all)
  }
  return all
}
