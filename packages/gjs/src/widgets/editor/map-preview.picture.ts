import { isLayerDataVisible, type MapData } from '@pixelrpg/engine'

/** How many different tiles a map shows: a meadow has one or two, a village dozens. */
function varietyOf(map: MapData): number {
  const tiles = new Set<string>()
  for (const layer of map.layers ?? []) {
    if (!isLayerDataVisible(layer)) continue
    for (const { spriteSetId, spriteId } of layer.sprites ?? []) tiles.add(`${spriteSetId}/${spriteId}`)
  }
  return tiles.size
}

/**
 * The map that stands for a whole game: the one it starts on, which its author
 * knows best, unless that is nearly bare beside another one.
 */
export function pictureMap(maps: readonly MapData[], startMapId: string | undefined): MapData | undefined {
  const start = maps.find(({ id }) => id === startMapId) ?? maps[0]
  if (!start) return undefined
  const ranked = maps.map((map) => ({ map, variety: varietyOf(map) }))
  const richest = ranked.reduce((best, next) => (next.variety > best.variety ? next : best))
  return varietyOf(start) * 3 < richest.variety ? richest.map : start
}
