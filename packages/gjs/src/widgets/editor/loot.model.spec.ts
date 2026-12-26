import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData } from '@pixelrpg/engine'

import { lootOf, waitingForDefeat } from './loot.model.ts'

const FOE = { type: 'hostile' }
const BEATEN = { type: 'trigger', on: 'defeated' }
const BUTTON = { type: 'trigger', on: 'action-button' }
const give = (id: string, itemId: string) => ({ id, type: 'give-item', itemId })
const list = (...actions: unknown[]) => ({ type: 'actions', actions }) as ComponentData
const NOTHING = { itemIds: [], gold: 0, dropItemId: null, place: null }

export default async () => {
  await describe('what an enemy leaves behind', async () => {
    await it('is what its actions give and what lies there', async () => {
      const inside = { id: 'if', type: 'if', condition: { flag: 'x' }, otherwise: [give('b', 'gem')] }
      const gold = { id: 'g', type: 'change-gold', amount: 5 }
      const pays = { id: 'p', type: 'change-gold', amount: -2 }
      const foe = { ...FOE, dropItemId: 'heart' }
      expect(lootOf([foe, BEATEN, list(inside, give('a', ''), gold, pays)])).toStrictEqual({
        itemIds: ['gem', ''],
        gold: 5,
        dropItemId: 'heart',
        place: { path: [{ action: 'if', body: 'otherwise' }], action: 'b' },
      })
    })

    await it('is nothing yet for a new enemy, also for one made of a person', async () => {
      expect(lootOf([FOE, BEATEN, list()])).toStrictEqual(NOTHING)
      expect(lootOf([FOE])).toStrictEqual(NOTHING)
      expect(lootOf([FOE, BUTTON, { type: 'dialogue', lines: ['Hi'] }])).toStrictEqual(NOTHING)
    })

    await it('is not asked of who is no enemy, or one to talk to', async () => {
      expect(lootOf([BEATEN, list(give('a', 'gem'))])).toBe(null)
      expect(lootOf([{ ...FOE, behaviour: 'stationary' }, BUTTON, list()])).toBe(null)
      expect(lootOf([FOE, BUTTON, list(give('a', 'gem'))])).toBe(null)
    })

    await it('lets the actions wait for the defeat', async () => {
      expect(waitingForDefeat([FOE, { ...BUTTON, once: true }])).toStrictEqual([FOE, { ...BEATEN, once: true }])
    })
  })
}
