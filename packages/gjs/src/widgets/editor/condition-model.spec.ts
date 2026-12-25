import { describe, expect, it } from '@gjsify/unit'

import type { Condition } from '@pixelrpg/engine'
import {
  addLeaf,
  CONDITION_KINDS,
  changeConditionKind,
  type ConditionFlag,
  conditionKindOf,
  conditionSummary,
  defaultLeaf,
  kindsForTask,
  leafForFlag,
  leafKindForFlag,
  leavesOf,
  removeLeaf,
  replaceLeaf,
  itemQty,
  whenSentence,
} from './condition-model.ts'

const FLAGS: ConditionFlag[] = [
  { value: 'coins', label: 'Coins', kind: 'number' },
  { value: 'key', label: 'Has Key', kind: 'yes-no' },
  { value: 'mood', label: 'Mood', kind: 'text' },
]

export default async () => {
  await describe('condition-model', async () => {
    await it('keeps a condition that is still being filled in', async () => {
      expect(conditionKindOf({ type: 'flag-is', flag: '', equals: true })).toBe('flag-is')
      expect(conditionKindOf({ type: 'counter', flag: '', op: '≥', value: 1 })).toBe('counter')
      expect(conditionKindOf({ type: 'has-item', itemId: '' })).toBe('has-item')
      expect(conditionKindOf({ type: 'all', of: [{ type: 'has-item', itemId: '' }] })).toBe('all')
    })

    await it('reads the shorthand as a flag-is row and rejects non-conditions', async () => {
      expect(conditionKindOf({ flag: 'key' })).toBe('flag-is')
      expect(conditionKindOf({ type: 'counter', flag: 'coins', op: '≥', value: 3 })).toBe('counter')
      expect(conditionKindOf({ type: 'not', of: { flag: 'key' } })).toBe('not')
      expect(conditionKindOf({ type: 'any', of: [{ type: 'all', of: [] }] })).toBe(null)
      expect(conditionKindOf('nope')).toBe(null)
    })

    await it('picks the leaf shape by the flag kind', async () => {
      expect(leafKindForFlag('number')).toBe('counter')
      expect(leafKindForFlag('yes-no')).toBe('flag-is')
      expect(leafKindForFlag('text')).toBe('flag-is')
      expect(leafKindForFlag(undefined)).toBe('flag-is')
    })

    await it('reshapes a leaf when its flag changes kind', async () => {
      const counter = defaultLeaf('counter', 'coins')
      expect(leafForFlag(counter, 'key', 'yes-no')).toStrictEqual({ type: 'flag-is', flag: 'key', equals: true })
      expect(leafForFlag(counter, 'mood', 'text')).toStrictEqual({ type: 'flag-is', flag: 'mood', equals: '' })
      const key = { type: 'flag-is', flag: 'key', equals: false } as const
      expect(leafForFlag(key, 'coins', 'number')).toStrictEqual({ type: 'counter', flag: 'coins', op: '≥', value: 1 })
      expect(leafForFlag(key, 'other', 'yes-no')).toStrictEqual({ type: 'flag-is', flag: 'other', equals: false })
      const kept = { type: 'counter', flag: 'coins', op: '<', value: 7 } as const
      expect(leafForFlag(kept, 'gems', 'number')).toStrictEqual({ type: 'counter', flag: 'gems', op: '<', value: 7 })
    })

    await it('changes the top shape and keeps what it can', async () => {
      const leaf = { type: 'counter', flag: 'coins', op: '>', value: 2 } as const
      expect(changeConditionKind(leaf, 'all', FLAGS)).toStrictEqual({ type: 'all', of: [leaf] })
      expect(changeConditionKind({ type: 'all', of: [leaf, { flag: 'key' }] }, 'not', FLAGS)).toStrictEqual({
        type: 'not',
        of: leaf,
      })
      expect(changeConditionKind({ type: 'any', of: [{ flag: 'key' }, leaf] }, 'all', FLAGS)).toStrictEqual({
        type: 'all',
        of: [{ flag: 'key' }, leaf],
      })
      expect(changeConditionKind({ type: 'any', of: [leaf] }, 'counter', FLAGS)).toStrictEqual(leaf)
      expect(changeConditionKind(undefined, 'flag-is', FLAGS)).toStrictEqual({
        type: 'flag-is',
        flag: 'coins',
        equals: true,
      })
      expect(changeConditionKind(leaf, 'has-item', FLAGS)).toStrictEqual({ type: 'has-item', itemId: '' })
    })

    await it('has what a task mostly asks for first, and loses no kind over it', async () => {
      expect(kindsForTask(CONDITION_KINDS)).toStrictEqual([
        'has-item',
        'flag-is',
        'counter',
        'comes-along',
        'talked-to',
        'all',
        'any',
        'not',
      ])
    })

    await it('edits a group one level deep and never empties it', async () => {
      const group: Condition = { type: 'all', of: [{ flag: 'key' }] }
      const added = addLeaf(group, defaultLeaf('counter', 'coins'))
      expect(added).toStrictEqual({ type: 'all', of: [{ flag: 'key' }, defaultLeaf('counter', 'coins')] })
      expect(removeLeaf(added, 0)).toStrictEqual({ type: 'all', of: [defaultLeaf('counter', 'coins')] })
      expect(removeLeaf(group, 0)).toStrictEqual(group)
      expect(replaceLeaf(added, 1, { flag: 'mood', equals: 'x' })).toStrictEqual({
        type: 'all',
        of: [{ flag: 'key' }, { flag: 'mood', equals: 'x' }],
      })
      expect(replaceLeaf({ type: 'not', of: { flag: 'key' } }, 0, { flag: 'mood' })).toStrictEqual({
        type: 'not',
        of: { flag: 'mood' },
      })
      expect(addLeaf({ type: 'not', of: { flag: 'key' } }, { flag: 'mood' })).toStrictEqual({
        type: 'not',
        of: { flag: 'key' },
      })
    })

    await it('says the condition the way a child would', async () => {
      expect(conditionSummary({ type: 'counter', flag: 'coins', op: '≥', value: 3 }, FLAGS)).toBe('“Coins” ≥ 3')
      expect(conditionSummary({ type: 'flag-is', flag: 'key' }, FLAGS)).toBe('“Has Key” is yes')
      expect(conditionSummary({ flag: 'key', equals: false }, FLAGS)).toBe('“Has Key” is no')
      expect(conditionSummary({ flag: 'mood', equals: 'happy' }, FLAGS)).toBe('“Mood” is “happy”')
      expect(
        conditionSummary(
          { type: 'all', of: [{ flag: 'key' }, { type: 'counter', flag: 'coins', op: '≠', value: 0 }] },
          FLAGS,
        ),
      ).toBe('“Has Key” is yes and “Coins” ≠ 0')
      expect(conditionSummary({ type: 'any', of: [{ flag: 'key' }, { flag: 'mood', equals: 'a' }] }, FLAGS)).toBe(
        '“Has Key” is yes or “Mood” is “a”',
      )
      expect(conditionSummary({ type: 'not', of: { flag: 'key' } }, FLAGS)).toBe('Not: “Has Key” is yes')
      expect(conditionSummary({ flag: 'gone' }, FLAGS)).toBe('“…” is yes')
      expect(conditionSummary({ type: 'has-item', itemId: 'sword' }, FLAGS)).toBe('“sword” is in the bag')
    })

    await it('says a state card\'s condition as one whole "When" sentence', async () => {
      expect(whenSentence({ type: 'counter', flag: 'coins', op: '≥', value: 3 }, FLAGS)).toBe('When “Coins” ≥ 3')
      expect(whenSentence({ flag: 'key' }, FLAGS)).toBe('When “Has Key” is yes')
      expect(whenSentence({ flag: 'key', equals: false }, FLAGS)).toBe('When “Has Key” is no')
      expect(whenSentence({ flag: 'mood', equals: 'happy' }, FLAGS)).toBe('When “Mood” is “happy”')
      expect(
        whenSentence(
          { type: 'all', of: [{ flag: 'key' }, { type: 'counter', flag: 'coins', op: '≠', value: 0 }] },
          FLAGS,
        ),
      ).toBe('When all of: “Has Key” is yes; “Coins” ≠ 0')
      expect(whenSentence({ type: 'any', of: [{ flag: 'key' }, { flag: 'mood', equals: 'a' }] }, FLAGS)).toBe(
        'When any of: “Has Key” is yes; “Mood” is “a”',
      )
      expect(whenSentence({ type: 'not', of: { flag: 'key' } }, FLAGS)).toBe('When not: “Has Key” is yes')
      expect(whenSentence({ type: 'has-item', itemId: 'sword' }, FLAGS)).toBe('When the player has item sword')
      expect(whenSentence(undefined, FLAGS)).toBe('Only when switched on by an action')
    })

    await it('says how many of an item a condition needs', async () => {
      expect(itemQty({})).toBe(1)
      expect(itemQty({ qty: 3 })).toBe(3)
      expect(itemQty({ qty: 0 })).toBe(1)
      expect(conditionSummary({ type: 'has-item', itemId: 'rupee', qty: 3 }, FLAGS)).toBe('3 × “rupee” in the bag')
      expect(conditionSummary({ type: 'has-item', itemId: 'rupee', qty: 1 }, FLAGS)).toBe('“rupee” is in the bag')
      expect(whenSentence({ type: 'has-item', itemId: 'rupee', qty: 3 }, FLAGS)).toBe('When the player has 3 × rupee')
    })

    await it('treats a leaf with no flag picked yet as a leaf, not a group', async () => {
      const blank = defaultLeaf('flag-is')
      expect(leavesOf(blank)).toStrictEqual([blank])
      expect(conditionSummary(blank, FLAGS)).toBe('“…” is yes')
      const counter = defaultLeaf('counter')
      expect(leavesOf(counter)).toStrictEqual([counter])
      expect(typeof conditionSummary({ type: 'all', of: [blank, counter] }, FLAGS)).toBe('string')
    })
  })
}
