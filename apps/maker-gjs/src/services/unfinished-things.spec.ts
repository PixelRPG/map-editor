import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityDefinition } from '@pixelrpg/engine'

import { unfinishedThings } from './unfinished-things.ts'

const thing = (id: string, components: unknown[], states?: unknown[]) =>
  ({ id, name: id, components: components as ComponentData[], ...(states ? { states } : {}) }) as EntityDefinition

export default async () => {
  await describe('unfinished things', async () => {
    const found = (...entityLibrary: EntityDefinition[]) => unfinishedThings({ entityLibrary }).map(({ id }) => id)

    await it('finds what is still to be chosen, at any depth', async () => {
      const give = { id: 'g', type: 'give-item', itemId: '' }
      const nested = { id: 'r', type: 'repeat', times: 2, actions: [give] }
      expect(
        found(
          thing('shop', [{ type: 'shop', stock: [{ itemId: 'herb' }, { itemId: '' }] }]),
          thing('pickup', [{ type: 'item', itemId: '', qty: 1 }]),
          thing('chest', [{ type: 'actions', actions: [nested] }]),
          thing('lever', [], [{ id: 'on', components: [{ type: 'actions', actions: [give] }] }]),
        ),
      ).toStrictEqual(['shop', 'pickup', 'chest', 'lever'])
    })

    await it('leaves alone what may be empty', async () => {
      expect(
        found(
          thing('shop', [{ type: 'shop', stock: [{ itemId: 'herb' }] }]),
          thing('sign', [{ type: 'dialogue', lines: [{ en: '' }], voice: '' }]),
          thing('ghost', [{ type: 'visual', spriteSetId: '' }]),
          // Each door on a map has a row of its own.
          thing('door', [{ type: 'teleport', targetMapId: '' }]),
        ),
      ).toStrictEqual([])
    })
  })
}
