/**
 * After "Remove" the keyboard must not be in another field: GTK marks all the
 * words in it, and the next letter would write over them. Needs GTK and a
 * display, like the other probes.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData } from '@pixelrpg/engine'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const say = (id: string, text: string) => ({ id, type: 'show-text', text })
/** An "If" whose first branch says `then`, as the engine reads it. */
const ifBlock = (condition: object, then: object[], rest: object = {}) => ({
  id: 'i',
  type: 'if',
  condition,
  then,
  ...rest,
})
const answer = (id: string) => ({ id, label: id, actions: [] })

export default async () => {
  await describe('the keyboard after “Remove”', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./removal-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: it is in no field')
      return
    }
    const open = (...components: object[]) => probe.openForRemoval(components as ComponentData[])
    const listOf = (components: ComponentData[], key: string) => components[0][key]

    await it('is on the menu of a line beside it, or on "Add a line"', async () => {
      const thing = await open({ type: 'dialogue', lines: ['One', 'Two', 'Three'] })
      expect(await thing.choose('Line 3', 'row.remove')).toBe('menu')
      expect(listOf(thing.components(), 'lines')).toStrictEqual(['One', 'Two'])
      expect(await thing.choose('Line 1', 'row.remove')).toBe('menu')
      expect(await thing.choose('Line 1', 'row.remove')).toBe('no field')
      expect(listOf(thing.components(), 'lines')).toStrictEqual([])
      thing.close()
    })

    await it('stays on the menu of a line that was moved', async () => {
      const thing = await open({ type: 'dialogue', lines: ['One', 'Two'] })
      expect(await thing.choose('Line 2', 'row.move-up')).toBe('menu')
      expect(listOf(thing.components(), 'lines')).toStrictEqual(['Two', 'One'])
      thing.close()
    })

    await it('goes with the goods of a shop, which stay open or shut', async () => {
      const shop = await open({
        type: 'shop',
        stock: [
          { itemId: 'a', price: 1 },
          { itemId: 'b', price: 2 },
          { itemId: 'c', price: 3 },
        ],
      })
      const prices = () => (listOf(shop.components(), 'stock') as { price: number }[]).map(({ price }) => price)
      await shop.openCard('1 coin')
      expect(await shop.choose('1 coin', 'row.move-down')).toBe('menu')
      expect([prices(), shop.keyboardAt(), shop.openOnes()]).toStrictEqual([[2, 1, 3], '1 coin', ['1 coin']])
      expect(await shop.choose('2 coins', 'row.remove')).toBe('menu')
      expect([prices(), shop.keyboardAt(), shop.openOnes()]).toStrictEqual([[1, 3], '1 coin', ['1 coin']])
      await shop.choose('1 coin', 'row.remove')
      expect(await shop.choose('3 coins', 'row.remove')).toBe('no field')
      expect(prices()).toStrictEqual([])
      shop.close()
    })

    await it('is in no field after a line of the talk, an answer or an action', async () => {
      const [bell, words] = [{ type: 'has-item', itemId: 'bell' }, ['b', 'c', 'd'].map((id) => say(id, id))]
      const otherwise = [say('a', 'One')]
      const talk = await open({
        type: 'actions',
        actions: [ifBlock(bell, words, { otherwise })],
      })
      // The first bin takes out the whole talk, the others a line of it.
      expect(await talk.bin(3)).not.toContain('types over')
      expect(await talk.bin(1)).not.toContain('types over')
      expect(JSON.stringify(talk.components())).toContain(JSON.stringify([say('c', 'c')]))
      expect(await talk.bin(0)).toBe('menu')
      expect(JSON.stringify(talk.components())).toContain('"lines":["One"]')
      talk.close()

      const options = ['Yes', 'No', 'Later'].map(answer)
      const ask = await open({ type: 'actions', actions: [{ id: 'q', type: 'ask', prompt: 'Well?', options }] })
      await ask.openCards()
      expect(await ask.choose('Answer 3', 'row.remove')).not.toContain('types over')
      expect(JSON.stringify(ask.components())).not.toContain('Later')
      ask.close()

      const steps = await open({ type: 'actions', actions: [say('a', 'One'), say('b', 'Two')] })
      await steps.openCards()
      expect(await steps.choose('Show text: Two', 'row.remove')).not.toContain('types over')
      steps.close()
    })

    await it('is in no field after a condition', async () => {
      const of = ['bell', 'coin'].map((itemId) => ({ type: 'has-item', itemId }))
      const block = ifBlock({ type: 'all', of }, [say('a', 'One')])
      const thing = await open({ type: 'actions', actions: [block, say('b', 'Two')] })
      await thing.openCards()
      expect(await thing.bin(1)).not.toContain('types over')
      thing.close()
    })
  })
}
