import type { LayerData, MapData, ObjectPlacement } from '../types/data/index.ts'

type Id = string | null | undefined

/** The thing with this id on the map; `undefined` without a map, without an id, or when nothing has it. */
export function placementById(map: MapData | null | undefined, id: Id): ObjectPlacement | undefined {
  return map?.objectPlacements?.find((placement) => placement.id === id)
}

/** The layer with this id on the map; `undefined` without a map, without an id, or when no layer has it. */
export function layerById(map: MapData | null | undefined, id: Id): LayerData | undefined {
  return map?.layers?.find((layer) => layer.id === id)
}
