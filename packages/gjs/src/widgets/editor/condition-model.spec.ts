import { describe, expect, it } from '@gjsify/unit'

import type { Condition } from '@pixelrpg/engine'
import {
  addLeaf,
  askableKinds,
  CONDITION_KINDS,
  changeConditionKind,
  type ConditionFlag,
  type ConditionKind,
  conditionKindOf,
  conditionSummary,
  defaultLeaf,
  firstQuestion,
  freshLeaf,
  kindsFor,
  kindsForTask,
  leafForFlag,
  leafKindForFlag,
  leavesOf,
  playersRange,
  questionOf,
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

    await it('never asks first about what each thing remembers on its own', async () => {
      const visits: ConditionFlag = { value: 'visits', label: 'Visits', kind: 'number' }
      expect(conditionKindOf(firstQuestion({ flags: [visits] }))).toBe('counter')
      expect(conditionKindOf(firstQuestion({ flags: [{ ...visits, own: true }] }))).toBe('flag-is')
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
      expect(changeConditionKind(leaf, 'all', { flags: FLAGS })).toStrictEqual({ type: 'all', of: [leaf] })
      expect(changeConditionKind({ type: 'all', of: [leaf, { flag: 'key' }] }, 'not', { flags: FLAGS })).toStrictEqual({
        type: 'not',
        of: leaf,
      })
      expect(changeConditionKind({ type: 'any', of: [{ flag: 'key' }, leaf] }, 'all', { flags: FLAGS })).toStrictEqual({
        type: 'all',
        of: [{ flag: 'key' }, leaf],
      })
      expect(changeConditionKind({ type: 'any', of: [leaf] }, 'counter', { flags: FLAGS })).toStrictEqual(leaf)
      expect(changeConditionKind(undefined, 'flag-is', { flags: FLAGS })).toStrictEqual({
        type: 'flag-is',
        flag: '',
        equals: true,
      })
      expect(changeConditionKind(leaf, 'has-item', { flags: FLAGS })).toStrictEqual({ type: 'has-item', itemId: '' })
    })

    await it('has what a task mostly asks for first, and loses no kind over it', async () => {
      expect(kindsForTask(CONDITION_KINDS)).toStrictEqual([
        'has-item',
        'talked-to',
        'has-gold',
        'task-done',
        'answered',
        'comes-along',
        'flag-is',
        'counter',
        'players',
        'all',
        'any',
        'not',
      ])
    })

    await it('begins with a kind the game has something for, and never chooses for you', async () => {
      const [items, tasks] = [[{ value: 'fish' }], [{ value: 'visit' }]]
      expect(firstQuestion({ flags: FLAGS, items, tasks })).toStrictEqual({ type: 'has-item', itemId: '' })
      expect(firstQuestion({ flags: FLAGS, items: [], tasks })).toStrictEqual({ type: 'task-done', taskId: '' })
      expect(firstQuestion({ flags: FLAGS.filter(({ kind }) => kind === 'number') })).toStrictEqual(
        defaultLeaf('counter'),
      )
      expect(firstQuestion({})).toStrictEqual(defaultLeaf('flag-is'))
      expect(kindsFor({ tasks }, CONDITION_KINDS)).toStrictEqual([
        'task-done',
        'has-item',
        'has-gold',
        'talked-to',
        'answered',
        'comes-along',
        'flag-is',
        'counter',
        'players',
        'all',
        'any',
        'not',
      ])
    })

    await it('asks how many play only in a game for several, or where it is asked already', async () => {
      const offered = (players: number | undefined, shown: ConditionKind = 'has-item') =>
        askableKinds({ players }, CONDITION_KINDS, shown).includes('players')
      expect([offered(undefined), offered(1), offered(2), offered(1, 'players')]).toStrictEqual([
        false,
        false,
        true,
        true,
      ])
      // Whoever makes a game for several still mostly asks for something else.
      expect(firstQuestion({ players: 2 })).toStrictEqual(defaultLeaf('flag-is'))
      expect(changeConditionKind({ flag: 'key' }, 'players')).toStrictEqual({ type: 'players', atLeast: 2 })
    })

    await it('has a number to choose only where more than two can play, or are asked for', async () => {
      const range = (atLeast: number, players?: number) => {
        const { min, max } = playersRange({ type: 'players', atLeast }, players) ?? {}
        return [min, max]
      }
      expect([range(2), range(2, 2), range(2, 4)]).toStrictEqual([
        [undefined, undefined],
        [undefined, undefined],
        [2, 4],
      ])
      // What is stored is shown as it is.
      expect([range(3, 2), range(1, 2)]).toStrictEqual([
        [2, 3],
        [1, 2],
      ])
    })

    await it('says how many play, in a sentence and inside a group', async () => {
      const two = { type: 'players', atLeast: 2 } as const
      const fewer = { ...two, equals: false }
      const words = (condition: Condition) => [conditionSummary(condition, []), whenSentence(condition, [])]
      expect(words(two)).toStrictEqual(['at least 2 play', 'When at least 2 play'])
      expect(words(fewer)).toStrictEqual(['only one plays', 'When only one plays'])
      expect(words({ ...fewer, atLeast: 3 })).toStrictEqual(['fewer than 3 play', 'When fewer than 3 play'])
      expect(words({ type: 'not', of: two })[1]).toBe('When not: at least 2 play')
    })

    await it('says how many coins, in a sentence and inside a group', async () => {
      const one = { type: 'has-gold', amount: 1 } as const
      const fewer = { type: 'has-gold', amount: 5, equals: false } as const
      const words = (condition: Condition) => [conditionSummary(condition, []), whenSentence(condition, [])]
      expect(words(one)[0]).toBe('at least 1 coin in the purse')
      expect(words(fewer)).toStrictEqual([
        'fewer than 5 coins in the purse',
        'When fewer than 5 coins are in the purse',
      ])
      expect(words({ type: 'all', of: [one, fewer] })[1]).toBe(
        'When all of: at least 1 coin in the purse; fewer than 5 coins in the purse',
      )
      expect(changeConditionKind({ flag: 'key' }, 'has-gold')).toStrictEqual(one)
    })

    await it('says what was answered, in a sentence and inside a group', async () => {
      const yes = { type: 'answered', askedBy: { kind: 'thing', id: 'ann' }, askId: 'q', optionId: 'yes' } as const
      const words = (condition: Condition) => [
        conditionSummary(condition, [], undefined, undefined, undefined, undefined, ({ optionId }) => ({
          question: 'May I?',
          answer: optionId && 'Yes',
        })),
        whenSentence(condition, [], undefined, undefined, undefined, undefined, ({ optionId }) => ({
          question: 'May I?',
          answer: optionId && 'Yes',
        })),
      ]
      expect(words(yes)).toStrictEqual(['the answer to “May I?” was “Yes”', 'When the answer to “May I?” was “Yes”'])
      expect(words({ ...yes, optionId: null })).toStrictEqual([
        'nobody has asked “May I?” yet',
        'When nobody has asked “May I?” yet',
      ])
      expect(words({ type: 'not', of: yes })[1]).toBe('When not: the answer to “May I?” was “Yes”')
    })

    await it('lets somebody ask only about the talk with themselves', async () => {
      const ann = { mapId: 'm', mapName: 'Town', placementId: 'p', label: 'Ann', entityId: 'ann', talks: true }
      const game = {
        items: [{ value: 'fish' }],
        placements: [ann, { ...ann, entityId: 'sign', talks: false }],
      } as never
      expect(questionOf('ann', game)).toStrictEqual({ type: 'talked-to', entityId: 'ann' })
      expect(questionOf('sign', game)).toStrictEqual({ type: 'has-item', itemId: '' })
    })

    await it('takes the own flag of a task, and no other', async () => {
      const game = { flags: FLAGS, ownFlag: 'key' }
      expect(freshLeaf('flag-is', game)).toStrictEqual({ type: 'flag-is', flag: 'key', equals: true })
      expect(freshLeaf('counter', game)).toStrictEqual(defaultLeaf('counter'))
      expect(changeConditionKind({ type: 'has-item', itemId: 'fish' }, 'flag-is', game)).toStrictEqual(
        defaultLeaf('flag-is', 'key'),
      )
    })

    await it('asks about a task by what it says', async () => {
      const done = { type: 'task-done', taskId: 'visit' } as const
      const name = (id: string) => (id === 'visit' ? 'Visit Granny' : '?')
      const same = (id: string) => id
      const said = (condition: Condition) => [
        conditionSummary(condition, FLAGS, undefined, same, same, name),
        whenSentence(condition, FLAGS, undefined, same, same, name),
      ]
      expect(said(done)).toStrictEqual(['“Visit Granny” is done', 'When “Visit Granny” is done'])
      expect(said({ ...done, equals: false })).toStrictEqual([
        '“Visit Granny” is not done yet',
        'When “Visit Granny” is not done yet',
      ])
      expect(said({ type: 'not', of: done })[1]).toBe('When not: “Visit Granny” is done')
      expect(said({ ...done, taskId: '' })[0]).toBe('“…” is done')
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
