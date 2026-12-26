import type { ActionData, Condition } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import type { IfAction } from './event-action-model.ts'
import {
  askingFor,
  handsOverAt,
  isHandedOver,
  isWantedEveryTime,
  withEveryTime,
  withHandOver,
} from './hand-over.model.ts'

const ITEMS = [
  { value: 'net', label: 'Net' },
  { value: 'fish', label: 'Fish' },
  { value: 'gate-key', label: 'Key', isKey: true },
]
const THANKS: ActionData = { id: 'thanks', type: 'show-text', text: 'Thanks!' }
const asks = (condition: Condition, ...then: ActionData[]): IfAction =>
  ({ id: 'if', type: 'if', condition, then }) as IfAction
const has = (itemId: string, qty?: number): Condition => ({ type: 'has-item', itemId, ...(qty && { qty }) })
const take = (itemId: string, qty?: number) => ({ id: 'take-1', type: 'take-item', itemId, ...(qty && { qty }) })

export default async () => {
  await describe('handing over what is asked for', async () => {
    await it('writes the ordinary step, as many as are asked for, and takes it out again', async () => {
      const block = asks(has('net', 3), THANKS)
      expect(isHandedOver(block, ITEMS)).toBe(false)
      const given = withHandOver(block, ITEMS, true, 'take-1')
      expect(given.then as object[]).toStrictEqual([take('net', 3), THANKS])
      expect(isHandedOver(given, ITEMS)).toBe(true)
      expect(withHandOver(given, ITEMS, true, 'take-2')).toBe(given)
      expect(withHandOver(given, ITEMS, false, '')).toStrictEqual(block)
    })

    await it('is not offered for a key, another question, several at once, or nothing chosen', async () => {
      const group = { type: 'all', of: [has('net'), has('fish')] } as Condition
      for (const condition of [has('gate-key'), has(''), { flag: 'met' } as Condition, group]) {
        expect(isHandedOver(asks(condition), ITEMS)).toBe(null)
        expect(withHandOver(asks(condition), ITEMS, true, 'x').then).toStrictEqual([])
      }
    })

    await it('goes along when the question asks for something else, and leaves a key where it is', async () => {
      const given = withHandOver(asks(has('net'), THANKS), ITEMS, true, 'take-1')
      expect(askingFor(given, has('fish', 2), ITEMS).then as object[]).toStrictEqual([take('fish', 2), THANKS])
      expect(askingFor(given, has('gate-key'), ITEMS).then).toStrictEqual([THANKS])
      expect(askingFor(given, { flag: 'met' } as Condition, ITEMS).then).toStrictEqual(given.then)
      expect(askingFor(asks(has('net'), THANKS), has('fish'), ITEMS).then).toStrictEqual([THANKS])
    })
  })

  await describe('handing it over once, or every time', async () => {
    const GIFT: ActionData = { id: 'gift', type: 'give-item', itemId: 'gate-key', qty: 1 }
    const GOLD: ActionData = { id: 'gold', type: 'change-gold', amount: 5 }
    const once = (action: ActionData) => ({ ...action, once: true })

    await it('is a mark on the step that takes it, and what one gets for it goes along', async () => {
      const given = withHandOver(asks(has('net'), THANKS, GIFT, GOLD), ITEMS, true, 'take-1', true)
      expect(given.then as object[]).toStrictEqual([{ ...take('net'), once: true }, THANKS, once(GIFT), once(GOLD)])
      expect(isWantedEveryTime(given, ITEMS)).toBe(false)
      const every = withEveryTime(given, ITEMS, true)
      expect(every.then as object[]).toStrictEqual([take('net'), THANKS, GIFT, GOLD])
      expect(isWantedEveryTime(every, ITEMS)).toBe(true)
      expect(withEveryTime(every, ITEMS, false)).toStrictEqual(given)
      expect(withEveryTime(every, ITEMS, true)).toBe(every)
    })

    await it('is no question where nothing is handed over', async () => {
      const block = asks(has('net'), THANKS)
      expect(isWantedEveryTime(block, ITEMS)).toBe(null)
      expect(withEveryTime(block, ITEMS, false)).toBe(block)
    })

    await it('asks anew for another item, and not for another number', async () => {
      const given = withHandOver(asks(has('net')), ITEMS, true, 'take-1', true)
      const [more] = askingFor(given, has('net', 2), ITEMS).then
      expect(more as object).toStrictEqual({ ...take('net', 2), once: true })
      const [other] = askingFor(given, has('fish'), ITEMS).then
      expect([other.type, other.once, other.id === 'take-1']).toStrictEqual(['take-item', true, false])
    })

    await it('tells a new step of the branch how often its item is given', async () => {
      const root = (every: boolean): ActionData[] => [
        withHandOver(asks(has('net'), { id: 'r', type: 'repeat', times: 2, actions: [] }), ITEMS, true, 't', !every),
      ]
      const then = [{ action: 'if', body: 'then' }]
      expect([true, false].map((every) => handsOverAt(root(every), then, ITEMS))).toStrictEqual(['every-time', 'once'])
      expect(handsOverAt(root(false), [], ITEMS)).toBe(null)
      expect(handsOverAt(root(false), [...then, { action: 'r', body: 'actions' }], ITEMS)).toBe(null)
    })
  })
}
