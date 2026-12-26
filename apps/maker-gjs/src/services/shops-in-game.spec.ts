import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapData, ObjectPlacement } from '@pixelrpg/engine'

import { shopsInGame } from './shops-in-game.ts'

const shop = (...itemIds: string[]) => ({ type: 'shop', stock: itemIds.map((itemId) => ({ itemId, price: 2 })) })
const thing = (id: string, ...components: EntityDefinition['components']): EntityDefinition => ({
  id,
  name: id.toUpperCase(),
  components,
})
const map = (id: string, ...objectPlacements: Partial<ObjectPlacement>[]) =>
  ({ id, name: `Map ${id}`, objectPlacements }) as MapData
const placed = (
  id: string,
  defId: string,
  ...components: EntityDefinition['components']
): Partial<ObjectPlacement> => ({
  id,
  defId,
  ...(components.length > 0 && { overrides: { components } }),
})

export default async () => {
  await describe('the shops of a game', async () => {
    const library = [thing('mia', shop('apple')), thing('tom', { type: 'movement' }), thing('new', shop())]
    const found = (...maps: MapData[]) =>
      shopsInGame({ entityLibrary: library }, maps).map(({ name, mapName, stock }) => [
        name,
        mapName,
        stock.map(({ itemId }) => itemId).join(),
      ])

    await it('names each that sells something, once however often it is placed', async () => {
      expect(found(map('a', placed('1', 'mia'), placed('2', 'mia'), placed('3', 'tom')))).toStrictEqual([
        ['MIA', undefined, 'apple'],
      ])
    })

    await it('names one that sells something else on a map with that map', async () => {
      const own = placed('1', 'mia', shop('rope'))
      const moved = placed('2', 'mia', { type: 'movement' })
      const same = placed('3', 'mia', shop('apple'))
      expect(found(map('a', own, moved, same), map('b', placed('4', 'tom', shop('lamp'))))).toStrictEqual([
        ['MIA', undefined, 'apple'],
        ['MIA', 'Map a', 'rope'],
        ['TOM', 'Map b', 'lamp'],
      ])
    })

    await it('finds nobody in a game without a shop', async () => {
      expect(shopsInGame(undefined, [])).toStrictEqual([])
      expect(shopsInGame({ entityLibrary: [thing('tom')] }, [map('a', placed('1', 'tom'))])).toStrictEqual([])
    })
  })
}
