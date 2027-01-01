import {
  AddLayerCommand,
  copyTileSprite,
  isInBounds,
  type LayerData,
  type MapData,
  PaintCellsCommand,
  type PaintedCell,
  RemoveLayerCommand,
  sameCellSprites,
  sameJsonValue,
  type TileSprite,
} from '@pixelrpg/engine'

import type { ProjectStore } from '../../services/project-store.ts'

type LayeredCell = PaintedCell & { readonly layerId: string }

/** What a call painted on a map, tile by tile, so an undo knows each of them. */
export interface PaintChange {
  readonly mapId: string
  readonly cells: readonly LayeredCell[]
  /** The sheets that came for it, and those that go again with it. */
  readonly sheets: { readonly come: readonly string[]; readonly go: readonly string[] }
  readonly layers: { readonly come: readonly LayerData[]; readonly go: readonly LayerData[] }
}

const cellsOf = (sprites: LayerData['sprites'] = []) => Map.groupBy(sprites, ({ x, y }) => `${x},${y}`)
const bare = ({ sprites: _, ...layer }: LayerData): LayerData => layer

/** What was painted between two states of a map, `null` for nothing. */
export function paintedBetween(before: MapData, after: MapData): PaintChange | null {
  if (sameJsonValue([before.layers, before.spriteSets], [after.layers, after.spriteSets])) return null
  const come = after.layers.filter(({ id }) => !before.layers.some((one) => one.id === id))
  const go = before.layers.filter(({ id }) => !after.layers.some((one) => one.id === id))
  const cells = [...after.layers, ...go].flatMap(({ id: layerId }) => {
    const [was, is] = [before, after].map(({ layers }) => cellsOf(layers.find(({ id }) => id === layerId)?.sprites))
    return [...new Set([...was.keys(), ...is.keys()])].flatMap((key): LayeredCell[] => {
      const [previousSprites, sprites] = [was, is].map((all) => (all.get(key) ?? []).map(copyTileSprite))
      const [tileX, tileY] = key.split(',').map(Number)
      // What lay on a part that is cut off goes with it.
      if (sameCellSprites(previousSprites, sprites) || !isInBounds(after, tileX, tileY)) return []
      return [{ layerId, tileX, tileY, sprites, previousSprites }]
    })
  })
  const [had, has] = [before, after].map(({ spriteSets = [] }) => spriteSets.map(({ id }) => id))
  const change = {
    mapId: after.id,
    cells,
    sheets: { come: has.filter((id) => !had.includes(id)), go: had.filter((id) => !has.includes(id)) },
    layers: { come: come.map(bare), go: go.map(bare) },
  }
  const parts = [cells, change.sheets.come, change.sheets.go, come, go]
  return parts.some(({ length }) => length > 0) ? change : null
}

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
