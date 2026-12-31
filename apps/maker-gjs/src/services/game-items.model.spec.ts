import { describe, expect, it } from '@gjsify/unit'
import { type GameProjectData, type MapData, textLanguages } from '@pixelrpg/engine'

import { buildItemRows } from './game-items.model.ts'
import { draftOfItem } from './items-edit.ts'

const project = {
  languages: { default: 'de', others: ['en'] },
  items: [
    { id: 'potion', name: { de: 'Trank', en: 'Potion' }, kind: 'thing', price: 5 },
    { id: 'key', name: 'Key', kind: 'key' },
    {
      id: 'chest',
      name: { de: 'Kiste', en: 'Box' },
      kind: 'thing',
      use: { actions: [{ id: 'u', type: 'give-item', itemId: 'chest' }] },
    },
  ],
  routines: [{ id: 'chest', name: 'Refill', actions: [{ id: 'r', type: 'give-item', itemId: 'chest' }] }],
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
      expect(rows.map((r) => r.id)).toStrictEqual(['potion', 'key', 'chest'])
      expect(rows[0].name).toBe('Trank')
      expect(rows[0].price).toBe(5)
      expect(rows[1].price).toBe(null)
    })

    await it('hands the form of an item all it says, also how it is seen', async () => {
      const sheets = [{ figure: 'child', spriteSetId: 'child-apron' }]
      const apron = { id: 'apron', name: 'Apron', kind: 'gear', slot: 'body', look: { isHidden: true, sheets } }
      const worn = { ...project, items: [apron] } as unknown as GameProjectData
      const [row] = buildItemRows({ project: worn, maps: [], characterIds: [] })
      const draft = draftOfItem(row.item, textLanguages(worn))
      expect([draft.slot, draft.isSeen, draft.sheets]).toStrictEqual(['body', false, sheets])
    })

    await it('leaves an unused item with no usages', async () => {
      expect(rows[1].usages.length).toBe(0)
    })

    await it('says how each place names the item and where a tap goes', async () => {
      const gives = rows[0].usages.find((u) => u.via === 'give-item' && u.mapName === null)!
      expect(gives.ownerName).toBe('Chest')
      expect(gives.link).toStrictEqual({ action: 'win.open-object', target: 'chest' })
      const drop = rows[0].usages.find((u) => u.via === 'hostile-drop')!
      expect(drop.link).toStrictEqual({ action: 'win.open-character', target: 'hero' })
    })

    await it('names a placed thing by its own name and links to the placement', async () => {
      const placed = rows[0].usages.find((u) => u.mapName === 'Forest')!
      expect(placed.ownerName).toBe('Big chest')
      expect(placed.link).toStrictEqual({ action: 'win.focus-placement', target: ['m', 'p1'] })
    })

    await it('links a routine to its page and an item to nothing, never to a thing of the same id', async () => {
      expect(rows[2].usages.map((u) => [u.ownerKind, u.ownerName, u.link])).toStrictEqual([
        ['item', 'Kiste', null],
        ['routine', 'Refill', { action: 'win.edit-routine', target: 'chest' }],
      ])
    })

    await it('gives every usage its own key', async () => {
      const keys = rows[0].usages.map((u) => u.key)
      expect(new Set(keys).size).toBe(keys.length)
    })
  })
}
