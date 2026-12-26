import {
  type ComponentData,
  type EntityDefinition,
  type GameProjectData,
  type MapData,
  resolvePlacementDefinition,
  type ShopStockEntry,
} from '@pixelrpg/engine'
import { type ShopChoice, stockOf } from '@pixelrpg/gjs/shop-stock'

const soldBy = (components: readonly ComponentData[]): ShopStockEntry[] =>
  components.flatMap((component) => (component.type === 'shop' ? stockOf(component) : []))

/**
 * Everybody who sells something, and what. One who sells something else on a
 * map than in the Library is named once more, with the map. What is for sale
 * only in another state is left out: that is a part of a shop, not a shop.
 */
export function shopsInGame(
  project: Pick<GameProjectData, 'entityLibrary'> | undefined,
  maps: readonly MapData[],
): ShopChoice[] {
  const library = project?.entityLibrary ?? []
  const seen = new Set<string>()
  const shopOf = ({ id, name, components }: EntityDefinition, map?: MapData): ShopChoice[] => {
    const stock = soldBy(components)
    const mark = JSON.stringify([id, stock])
    if (stock.length === 0 || seen.has(mark)) return []
    seen.add(mark)
    return [{ of: id, name, stock, ...(map && { mapName: map.name?.trim() || map.id }) }]
  }
  return [
    ...library.flatMap((thing) => shopOf(thing)),
    ...maps.flatMap((map) =>
      (map.objectPlacements ?? [])
        // Everybody else sells what the Library says.
        .filter(({ inline, overrides }) => inline || overrides?.components?.some(({ type }) => type === 'shop'))
        .flatMap((placement) => {
          const thing = resolvePlacementDefinition(placement, library)
          return thing ? shopOf(thing, map) : []
        }),
    ),
  ]
}
