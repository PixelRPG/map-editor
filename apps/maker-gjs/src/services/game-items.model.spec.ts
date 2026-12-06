import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { buildItemRows } from './game-items.model.ts'

const project = {
  languages: { default: 'de', others: ['en'] },
  items: [
    { id: 'potion', name: { de: 'Trank', en: 'Potion' }, kind: 'thing', price: 5 },
    { id: 'key', name: 'Key', kind: 'key' },
  ],
  entityLibrary: [
    {
      id: 'chest',
      name: 'Chest',
      components: [{ type: 'actions', actions: [{ id: 'a', type: 'give-item', itemId: 'potion' }] }],
    },
    { id: 'hero', name: 'Hero', components: [{ type: 'hostile', dropItemId: 'potion' }] },
  ],
} as unknown as GameProjectData

const maps = [
  {
    id: 'm',
    name: 'Forest',
    objectPlacements: [
      {
        id: 'p1',
        defId: 'chest',
        overrides: {
          name: 'Big chest',
          components: [{ type: 'actions', actions: [{ id: 'b', type: 'give-item', itemId: 'potion' }] }],
        },
      },
    ],
  },
] as unknown as MapData[]

export default async () => {
  await describe('buildItemRows', async () => {
    const rows = buildItemRows({ project, maps, characterIds: ['hero'] })

    await it('lists the items in project order, named in the default language', async () => {
      expect(rows.map((r) => r.id)).toStrictEqual(['potion', 'key'])
      expect(rows[0].name).toBe('Trank')
      expect(rows[0].price).toBe(5)
      expect(rows[1].price).toBe(null)
    })

    await it('leaves an unused item with no usages', async () => {
      expect(rows[1].usages.length).toBe(0)
    })

    await it('says how each place names the item and where a tap goes', async () => {
      const gives = rows[0].usages.find((u) => u.via === 'give-item' && u.mapName === null)!
      expect(gives.thingName).toBe('Chest')
      expect(gives.link).toStrictEqual({ action: 'win.open-object', target: 'chest' })
      const drop = rows[0].usages.find((u) => u.via === 'hostile-drop')!
      expect(drop.link).toStrictEqual({ action: 'win.open-character', target: 'hero' })
    })

    await it('names a placed thing by its own name and links to the placement', async () => {
      const placed = rows[0].usages.find((u) => u.mapName === 'Forest')!
      expect(placed.thingName).toBe('Big chest')
      expect(placed.link).toStrictEqual({ action: 'win.focus-placement', target: ['m', 'p1'] })
    })

    await it('gives every usage its own key', async () => {
      const keys = rows[0].usages.map((u) => u.key)
      expect(new Set(keys).size).toBe(keys.length)
    })
  })
}
