/** Where a layer is in the list: beside which others, wherever these are by now. */

import type { LayerData, LayerPlane } from '../types/data/LayerData.ts'

/** The layers below and above one in the list; `null` where there is none. */
export interface LayerNeighbours {
  readonly below: string | null
  readonly above: string | null
}

/** Where a layer is in the list, and in which plane. */
export interface LayerSpot extends LayerNeighbours {
  readonly plane: LayerPlane | undefined
}

export function neighboursOf(layers: readonly LayerData[], layerId: string): LayerNeighbours {
  const at = layers.findIndex(({ id }) => id === layerId)
  return { below: layers[at - 1]?.id ?? null, above: at < 0 ? null : (layers[at + 1]?.id ?? null) }
}

/** Where a layer goes to be beside the one it was beside. `layers` without it; `index` when neither is there. */
export function indexBeside(layers: readonly LayerData[], { below, above }: LayerNeighbours, index: number): number {
  const lower = below === null ? -1 : layers.findIndex(({ id }) => id === below)
  if (lower >= 0) return lower + 1
  const upper = above === null ? -1 : layers.findIndex(({ id }) => id === above)
  if (upper >= 0) return upper
  if (below === null) return 0
  return above === null ? layers.length : Math.max(0, Math.min(index, layers.length))
}

/** Whether the layer is still where it was: in its plane, beside one of the two it was between. */
export function isStillAt(layers: readonly LayerData[], layerId: string, spot: LayerSpot, plane: LayerPlane): boolean {
  const layer = layers.find(({ id }) => id === layerId)
  if (!layer || (layer.plane ?? plane) !== (spot.plane ?? plane)) return false
  const now = neighboursOf(layers, layerId)
  const has = (id: string | null) => id === null || layers.some((other) => other.id === id)
  if (!has(spot.below) && !has(spot.above)) return true
  return (has(spot.below) && now.below === spot.below) || (has(spot.above) && now.above === spot.above)
}
