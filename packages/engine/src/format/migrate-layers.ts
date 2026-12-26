import type { LayerData, MapData } from '../types/data/index.ts'

type OldLayer = LayerData & { tier?: LayerData['plane']; zIndex?: number }

/** `plane` was called `tier`, and `properties.z` ordered the layers where now their place in the list does. In place. */
export function migrateMapLayers(data: MapData): MapData {
  if (Array.isArray(data.layers)) data.layers = inOrderOfZ(data.layers.map(migrateLayer))
  return data
}

function migrateLayer(layer: OldLayer): LayerData {
  if (!layer || !('tier' in layer || 'zIndex' in layer)) return layer
  // `zIndex` never reached the screen.
  const { tier, zIndex: _gone, ...rest } = layer
  return tier && !rest.plane ? { ...rest, plane: tier } : rest
}

/** `properties.z` once ordered the layers; now their place in the list does. */
function inOrderOfZ(layers: LayerData[]): LayerData[] {
  if (!layers.some((layer) => layer?.properties && 'z' in layer.properties)) return layers
  const zOf = (layer: LayerData): number => Number(layer?.properties?.z ?? 0) || 0
  return [...layers]
    .sort((a, b) => zOf(a) - zOf(b))
    .map((layer) => {
      if (!layer?.properties || !('z' in layer.properties)) return layer
      const { z: _gone, ...properties } = layer.properties
      const { properties: _old, ...rest } = layer
      return Object.keys(properties).length > 0 ? { ...rest, properties } : rest
    })
}
