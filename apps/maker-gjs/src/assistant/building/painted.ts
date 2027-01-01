import {
  AddLayerCommand,
  copyTileSprite,
  type LayerData,
  type MapData,
  PaintCellsCommand,
  RemoveLayerCommand,
  sameCellSprites,
  type TileSprite,
} from '@pixelrpg/engine'

import { cellsOf, type PaintChange } from '../../services/painted-between.ts'
import type { ProjectStore } from '../../services/project-store.ts'

/** Paints it on the map of the game: all tiles are one edit, for a friend and for an undo in the maker. */
export function paintMap(store: ProjectStore, { mapId, cells, sheets, layers }: PaintChange): void {
  if (sheets.come.length > 0) store.mapSheets.attach(mapId, sheets.come)
  for (const layer of layers.come) store.editMap(mapId, () => new AddLayerCommand({ layer }))
  const [first] = cells
  if (first) {
    const command = new PaintCellsCommand({ layerId: first.layerId, label: { verb: 'paint' }, cells: [...cells] })
    store.editMap(mapId, () => command)
  }
  for (const layer of layers.go) {
    store.editMap(mapId, (map) => {
      const index = map.layers.findIndex(({ id }) => id === layer.id)
      return index < 0 ? null : new RemoveLayerCommand({ layer, index, placements: [] })
    })
  }
  for (const id of sheets.go) store.mapSheets.takeOff(mapId, id)
}

/**
 * Takes it out of the copy `map` again, tile by tile. Answers how many tiles
 * somebody painted since: those stay, and whoever asks has to say so.
 */
export function unpaint(map: MapData, { cells, sheets, layers }: PaintChange): number {
  let later = 0
  for (const [layerId, changed] of Map.groupBy(cells, (cell) => cell.layerId)) {
    const layer = map.layers.find(({ id }) => id === layerId)
    const there = cellsOf(layer?.sprites)
    for (const { tileX: x, tileY: y, sprites, previousSprites } of changed) {
      const now: readonly TileSprite[] = (there.get(`${x},${y}`) ?? []).map(copyTileSprite)
      if (sameCellSprites(now, previousSprites)) continue
      if (!layer || !sameCellSprites(now, sprites)) later++
      there.set(
        `${x},${y}`,
        previousSprites.map((sprite) => ({ ...sprite, x, y })),
      )
    }
    if (layer) layer.sprites = [...there.values()].flat().sort((a, b) => a.y - b.y || a.x - b.x)
  }
  const isUsed = ({ id, sprites = [] }: LayerData) =>
    sprites.length > 0 || map.objectPlacements?.some(({ layerId }) => layerId === id)
  const goes = (layer: LayerData) => layers.come.some(({ id }) => id === layer.id) && !isUsed(layer)
  map.layers = map.layers.filter((layer) => !goes(layer))
  const painted = new Set(map.layers.flatMap(({ sprites = [] }) => sprites.map(({ spriteSetId }) => spriteSetId)))
  map.spriteSets = map.spriteSets?.filter(({ id }) => !sheets.come.includes(id) || painted.has(id))
  return later
}
