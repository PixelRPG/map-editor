import { type BuildingPlan, type SpriteSetData, type SpriteSetResource, tilesOfBuilding } from '@pixelrpg/engine'

import { buildingsOf } from './palette.ts'

/**
 * What of a building a tile of a sheet can be: what one walks on inside, a window, which lies on a wall, a wall
 * that only buildings with a floor have, or one of a house. The floor of a cave is a path elsewhere, so only `inside` says that it is one.
 */
export type BuildingPart = 'floor' | 'window' | 'inside' | 'wall'

const known = new WeakMap<SpriteSetData, ReadonlyMap<number, BuildingPart>>()

/** The tiles of `set` its buildings are made of. One that is a wall of a house anywhere counts as that. */
export function buildingTiles(set: SpriteSetResource): ReadonlyMap<number, BuildingPart> {
  const before = known.get(set.data)
  if (before) return before
  const plans = buildingsOf(set).map(({ stamp }) => stamp.building.plan)
  const all = new Map<number, BuildingPart>()
  for (const part of ['floor', 'window', 'inside', 'wall'] as const) {
    for (const plan of plans) for (const tile of partsOf(plan)[part]) all.set(tile, part)
  }
  known.set(set.data, all)
  return all
}

function partsOf(plan: BuildingPlan): Readonly<Record<BuildingPart, readonly number[]>> {
  const window = plan.windows?.tiles ?? []
  const drawn = new Set(plan.inside ? plan.tiles[0].flat() : [])
  const floor = [
    ...drawn,
    ...(plan.colours ?? []).flatMap(({ tiles: [first, ...others] }) =>
      others.flatMap((look) => look.filter((_, i) => drawn.has(first[i]))),
    ),
  ]
  const isOther = new Set([...window, ...floor])
  const walls = tilesOfBuilding(plan).filter((tile) => tile >= 0 && !isOther.has(tile))
  return { window, floor, inside: plan.inside ? walls : [], wall: plan.inside ? [] : walls }
}
