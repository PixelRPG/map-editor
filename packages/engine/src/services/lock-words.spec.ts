import { describe, expect, it } from '@gjsify/unit'

import type { Condition, ConditionState } from '../types/data/Condition.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { LOCKED_BY_SWITCH_WORDS, LOCKED_WORDS, lockWords } from './lock-words.ts'

const ITEMS = [
  { id: 'key', name: { en: 'Golden key', de: 'Goldener Schlüssel' }, kind: 'key' },
  { id: 'coin', name: 'Coin', kind: 'thing' },
] as ItemDefinition[]
const EMPTY: ConditionState = { flags: {}, bag: {}, gold: 0 }
const key: Condition = { type: 'has-item', itemId: 'key' }
const lever: Condition = { type: 'flag-is', flag: 'lever', equals: true }

const says = (condition: Condition, text: string = LOCKED_WORDS.en, state = EMPTY, locale = 'en') =>
  lockWords(text, condition, state, ITEMS, { locale, fallback: 'en' })

export default async () => {
  await describe('what a lock says', async () => {
    await it('names the key, in the language that is played', async () => {
      expect(says(key)).toBe('It is locked. You need “Golden key”.')
      expect(says(key, LOCKED_WORDS.de, EMPTY, 'de')).toBe('Es ist abgeschlossen. Du brauchst „Goldener Schlüssel“.')
      expect(says({ type: 'has-item', itemId: 'coin', qty: 3 })).toBe('It is locked. You need 3 × “Coin”.')
    })

    await it('says for a switch that something else opens it', async () => {
      expect(says(lever)).toBe(LOCKED_BY_SWITCH_WORDS.en)
      expect(says({ flag: 'lever' }, LOCKED_WORDS.de)).toBe(LOCKED_BY_SWITCH_WORDS.de)
    })

    await it('says how many coins are needed', async () => {
      const toll: Condition = { type: 'has-gold', amount: 5 }
      expect(says(toll)).toBe('It is locked. You need 5 coins.')
      expect(says({ ...toll, amount: 1 }, LOCKED_WORDS.de)).toBe('Es ist abgeschlossen. Du brauchst 1 Münze.')
      expect(says({ type: 'all', of: [key, toll] })).toBe('It is locked. You need “Golden key”, 5 coins.')
      // The key or the coins: nobody could say which.
      expect(says({ type: 'any', of: [key, toll] })).toBe(LOCKED_WORDS.en)
      expect(says({ ...toll, equals: false }, LOCKED_WORDS.en, { ...EMPTY, gold: 9 })).toBe(LOCKED_WORDS.en)
    })

    await it('says how many have to play', async () => {
      const two: Condition = { type: 'players', atLeast: 2 }
      expect(says(two)).toBe('It is locked. At least 2 have to play.')
      expect(says(two, LOCKED_WORDS.de)).toBe('Es ist abgeschlossen. Dafür müssen mindestens 2 mitspielen.')
      // The key can be found alone, so it is named first.
      expect(says({ type: 'all', of: [key, two] })).toBe('It is locked. You need “Golden key”.')
      expect(says({ type: 'all', of: [key, two] }, LOCKED_WORDS.en, { ...EMPTY, bag: { key: 1 } })).toBe(
        'It is locked. At least 2 have to play.',
      )
      expect(says({ ...two, equals: false }, LOCKED_WORDS.en, { ...EMPTY, playing: 2 })).toBe(LOCKED_WORDS.en)
    })

    await it('names only what is still missing', async () => {
      const both: Condition = { type: 'all', of: [key, { type: 'has-item', itemId: 'coin' }, lever] } as Condition
      expect(says(both)).toBe('It is locked. You need “Golden key”, “Coin”.')
      expect(says(both, LOCKED_WORDS.en, { ...EMPTY, bag: { key: 1 } })).toBe('It is locked. You need “Coin”.')
      expect(says(both, LOCKED_WORDS.en, { ...EMPTY, bag: { key: 1, coin: 1 } })).toBe(LOCKED_BY_SWITCH_WORDS.en)
      // The lock of a door that remembers: the key, or that it was open before.
      expect(says({ type: 'any', of: [key, lever] } as Condition)).toBe('It is locked. You need “Golden key”.')
    })

    await it('leaves the words somebody wrote, and what it cannot name', async () => {
      const own = 'Bring me the key!'
      expect([says(key, own), says(lever, own)]).toStrictEqual([own, own])
      const others: Condition[] = [
        { type: 'has-item', itemId: 'gone' },
        { type: 'not', of: key } as Condition,
        { type: 'any', of: [key, { type: 'has-item', itemId: 'coin' }] } as Condition,
        { type: 'talked-to', entityId: 'granny' },
      ]
      for (const condition of others) expect(says(condition)).toBe(LOCKED_WORDS.en)
    })
  })
}
