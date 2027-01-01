import {
  copyTileSprite,
  isInBounds,
  type LayerData,
  type MapData,
  type PaintedCell,
  sameCellSprites,
  sameJsonValue,
} from '@pixelrpg/engine'

type LayeredCell = PaintedCell & { readonly layerId: string }

/** What was painted on a map, tile by tile, so an undo knows each of them. */
export interface PaintChange {
  readonly mapId: string
  readonly cells: readonly LayeredCell[]
  /** The sheets that came for it, and those that go again with it. */
  readonly sheets: { readonly come: readonly string[]; readonly go: readonly string[] }
  readonly layers: { readonly come: readonly LayerData[]; readonly go: readonly LayerData[] }
}

/** The tiles of a layer by their place, as `x,y`. */
export const cellsOf = (sprites: LayerData['sprites'] = []) => Map.groupBy(sprites, ({ x, y }) => `${x},${y}`)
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
