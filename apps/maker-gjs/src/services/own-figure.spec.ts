import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, ItemDefinition, SpriteSetData } from '@pixelrpg/engine'

import { giveOwnSheet, whoLooksLike } from './own-figure.ts'

const wears = (id: string, sheet: string, inState?: string): EntityDefinition => ({
  id,
  name: id,
  components: [{ type: 'visual', spriteSetId: sheet, spriteId: 1 }],
  ...(inState && {
    states: [{ id: 'asleep', components: [{ type: 'visual', spriteSetId: inState, spriteId: 2 }] }],
  }),
})

/** What of the store it needs, with a sheet "child" that is called like the one who wears it. */
function game() {
  const entities = [wears('Child', 'child'), wears('Robin', 'child', 'child'), wears('Owl', 'owl', 'child')]
  const items = [
    { id: 'apron', name: 'Apron', look: { sheets: [{ figure: 'child', spriteSetId: 'apron-of-child' }] } },
    { id: 'hat', name: 'Hat', look: { sheets: [{ figure: 'owl', spriteSetId: 'hat-of-owl' }] } },
  ] as unknown as ItemDefinition[]
  const data = { id: 'child', name: 'Robin', worldHeight: 16, sprites: [] } as unknown as SpriteSetData
  const imported: SpriteSetData[] = []
  const put = <T extends { id: string }>(list: T[], one: T) => {
    list[list.findIndex(({ id }) => id === one.id)] = one
    return true
  }
  const store = {
    resource: { spriteSets: new Map([['child', { data }]]) },
    pictures: { readSheet: (id: string) => (id === 'child' ? { data, image: new Uint8Array([1]) } : null) },
    comingSheets: {
      import: async ({ data }: { data: SpriteSetData }) => {
        imported.push(data)
        return { id: 'copy', name: data.name }
      },
    },
    findEntity: (id: string) => entities.find((one) => one.id === id),
    upsertEntity: (one: EntityDefinition) => put(entities, one),
    items: () => items,
    upsertItem: (one: ItemDefinition) => put(items, one),
  } as unknown as Parameters<typeof giveOwnSheet>[0]
  return { store, entities, items, imported }
}

export default async () => {
  await describe('a figure like this one, but my own', async () => {
    await it('has the copy in all of its states, and nobody else has it', async () => {
      const { store, entities, imported } = game()
      expect(await giveOwnSheet(store, 'Robin', 'child')).toBe('copy')
      expect(entities).toStrictEqual([
        wears('Child', 'child'),
        wears('Robin', 'copy', 'copy'),
        wears('Owl', 'owl', 'child'),
      ])
      // As tall as before, and no second one with this name in the list of looks.
      expect(imported.map(({ name, worldHeight }) => [name, worldHeight])).toStrictEqual([['Robin 2', 16]])
    })

    await it('puts on what was drawn for the old look', async () => {
      const { store, items } = game()
      await giveOwnSheet(store, 'Robin', 'child')
      expect(items.map(({ look }) => look?.sheets?.map(({ figure }) => figure))).toStrictEqual([
        ['child', 'copy'],
        ['owl'],
      ])
    })

    await it('counts whoever looks like that in one of their states', async () => {
      const { entities } = game()
      const names = (sheet: string) => whoLooksLike({ entityLibrary: entities }, sheet).map(({ name }) => name)
      expect([names('child'), names('owl'), names('nobody')]).toStrictEqual([['Child', 'Robin', 'Owl'], ['Owl'], []])
    })

    await it('changes nothing when the sheet cannot be read', async () => {
      const { store, entities } = game()
      expect(await giveOwnSheet(store, 'Robin', 'gone')).toBeNull()
      expect(entities[1]).toStrictEqual(wears('Robin', 'child', 'child'))
    })
  })
}
