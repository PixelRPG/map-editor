import type { Condition } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { conditionWords } from './condition-words.ts'

const WORDS: ReadonlyArray<readonly [when: Condition, words: string]> = [
  [{ flag: 'gate-open' }, 'gate-open'],
  [{ flag: 'gate-open', equals: false }, 'not gate-open'],
  [{ type: 'flag-is', flag: 'bread', equals: 'crown' }, 'bread is "crown"'],
  [{ type: 'counter', flag: 'planks', op: '≥', value: 3 }, 'planks ≥ 3'],
  [{ type: 'has-item', itemId: 'flour' }, 'has flour'],
  [{ type: 'has-item', itemId: 'flour', qty: 2 }, 'has 2 flour'],
  [{ type: 'has-gold', amount: 5, equals: false }, 'not (has 5 gold)'],
  [{ type: 'comes-along', entityId: 'beetle' }, 'beetle comes along'],
  [{ type: 'talked-to', entityId: 'owl', equals: false }, 'not (talked to owl)'],
  [{ type: 'talked-to', entityId: '' }, 'talked to (not chosen yet)'],
  [{ type: 'task-done', taskId: 'cake' }, 'task cake is done'],
  [
    { type: 'answered', askedBy: { kind: 'thing', id: 'baker' }, askId: 'look', optionId: 'star' },
    'question look of baker was answered star',
  ],
  [
    { type: 'answered', askedBy: { kind: 'routine', id: 'feast' }, askId: 'look', optionId: null },
    'question look of feast was not asked',
  ],
  [{ type: 'players', atLeast: 2 }, '2 or more play'],
  [{ type: 'all', of: [{ flag: 'a' }, { flag: 'b', equals: false }] }, 'a and not b'],
  [{ type: 'any', of: [{ flag: 'a' }, { type: 'has-item', itemId: 'b' }] }, 'a or has b'],
  [{ type: 'not', of: { type: 'has-item', itemId: 'b' } }, 'not (has b)'],
]

export default async () => {
  await describe('a condition in words', async () => {
    for (const [when, words] of WORDS) {
      await it(words, async () => {
        expect(conditionWords(when)).toBe(words)
      })
    }
  })
}
