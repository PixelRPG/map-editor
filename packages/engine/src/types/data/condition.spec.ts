import { describe, expect, it } from '@gjsify/unit'
import {
  COUNTER_OPERATORS,
  type CounterOperator,
  evaluateCondition,
  isCondition,
  isDraftCondition,
} from './Condition.ts'

const flags = { key: true, coins: 3, name: 'Ada', off: false }
const bag = { key: 1, rupee: 3 }
const state = { flags, bag, gold: 0 }

const COMPARE: { op: CounterOperator; value: number; actual: number; holds: boolean }[] = []
for (const [op, rows] of Object.entries({
  '=': [
    [3, 3, true],
    [2, 3, false],
  ],
  '≠': [
    [2, 3, true],
    [3, 3, false],
  ],
  '<': [
    [2, 3, true],
    [3, 3, false],
  ],
  '≤': [
    [3, 3, true],
    [4, 3, false],
  ],
  '>': [
    [4, 3, true],
    [3, 3, false],
  ],
  '≥': [
    [3, 3, true],
    [2, 3, false],
  ],
}) as [CounterOperator, [number, number, boolean][]][]) {
  for (const [actual, value, holds] of rows) COMPARE.push({ op, actual, value, holds })
}

export default async () => {
  await describe('evaluateCondition', async () => {
    await it('knows every operator', async () => {
      expect(new Set(COMPARE.map((c) => c.op)).size).toBe(COUNTER_OPERATORS.length)
    })

    for (const row of COMPARE) {
      await it(`counter ${row.actual} ${row.op} ${row.value} is ${row.holds}`, async () => {
        const cond = { type: 'counter', flag: 'n', op: row.op, value: row.value }
        expect(evaluateCondition(cond, { flags: { n: row.actual }, bag: {}, gold: 0 })).toBe(row.holds)
      })
    }

    await it('reads the shorthand as flag-is, equals defaulting to true', async () => {
      expect(evaluateCondition({ flag: 'key' }, state)).toBe(true)
      expect(evaluateCondition({ flag: 'off' }, state)).toBe(false)
      expect(evaluateCondition({ flag: 'name', equals: 'Ada' }, state)).toBe(true)
      expect(evaluateCondition({ flag: 'coins', equals: 3 }, state)).toBe(true)
    })

    await it('flag-is behaves like the shorthand', async () => {
      expect(evaluateCondition({ type: 'flag-is', flag: 'key' }, state)).toBe(true)
      expect(evaluateCondition({ type: 'flag-is', flag: 'key', equals: false }, state)).toBe(false)
      expect(evaluateCondition({ type: 'flag-is', flag: 'off', equals: false }, state)).toBe(true)
    })

    await it('is false for a missing flag and never throws', async () => {
      expect(evaluateCondition({ type: 'flag-is', flag: 'nope' }, state)).toBe(false)
      expect(evaluateCondition({ type: 'counter', flag: 'nope', op: '≥', value: 0 }, state)).toBe(false)
      expect(evaluateCondition({ type: 'counter', flag: 'nope', op: '<', value: 5 }, state)).toBe(false)
    })

    await it('is false when the flag kind does not match', async () => {
      expect(evaluateCondition({ type: 'counter', flag: 'name', op: '≥', value: 0 }, state)).toBe(false)
      expect(evaluateCondition({ type: 'counter', flag: 'key', op: '=', value: 1 }, state)).toBe(false)
      expect(evaluateCondition({ type: 'flag-is', flag: 'coins', equals: true }, state)).toBe(false)
    })

    await it('has-item compares the bag: present, absent, too few, exactly enough', async () => {
      const has = (itemId: string, qty?: number) => ({
        type: 'has-item',
        itemId,
        ...(qty === undefined ? {} : { qty }),
      })
      expect(evaluateCondition(has('key'), state)).toBe(true)
      expect(evaluateCondition(has('sword'), state)).toBe(false)
      expect(evaluateCondition(has('rupee', 4), state)).toBe(false)
      expect(evaluateCondition(has('rupee', 3), state)).toBe(true)
      expect(evaluateCondition(has('rupee', 2), state)).toBe(true)
    })

    await it('has-item answers false for an unknown id and never throws', async () => {
      for (const id of ['nope', '__proto__', 'constructor', 'toString']) {
        expect(evaluateCondition({ type: 'has-item', itemId: id }, state)).toBe(false)
      }
      expect(evaluateCondition({ type: 'has-item', itemId: 'key' }, { flags, bag: {}, gold: 0 })).toBe(false)
    })

    await it('not around has-item flips each of those', async () => {
      const not = (itemId: string, qty?: number) => ({
        type: 'not',
        of: { type: 'has-item', itemId, ...(qty === undefined ? {} : { qty }) },
      })
      expect(evaluateCondition(not('key'), state)).toBe(false)
      expect(evaluateCondition(not('sword'), state)).toBe(true)
      expect(evaluateCondition(not('rupee', 4), state)).toBe(true)
      expect(evaluateCondition(not('rupee', 3), state)).toBe(false)
      expect(evaluateCondition(not('nope'), state)).toBe(true)
    })

    await it('has-item rejects a quantity below one or not whole, and unknown siblings', async () => {
      expect(isCondition({ type: 'has-item', itemId: 'key', qty: 2 })).toBe(true)
      for (const qty of [0, -1, 1.5, Number.NaN, '2']) {
        expect(isCondition({ type: 'has-item', itemId: 'key', qty })).toBe(false)
      }
      expect(isCondition({ type: 'has-item', itemId: 'key', extra: 1 })).toBe(false)
    })

    await it('combines leaves with all / any / not', async () => {
      const yes = { type: 'flag-is', flag: 'key' }
      const no = { type: 'flag-is', flag: 'off' }
      expect(evaluateCondition({ type: 'all', of: [yes, yes] }, state)).toBe(true)
      expect(evaluateCondition({ type: 'all', of: [yes, no] }, state)).toBe(false)
      expect(evaluateCondition({ type: 'any', of: [no, yes] }, state)).toBe(true)
      expect(evaluateCondition({ type: 'any', of: [no, no] }, state)).toBe(false)
      expect(evaluateCondition({ type: 'not', of: no }, state)).toBe(true)
      expect(evaluateCondition({ type: 'not', of: yes }, state)).toBe(false)
    })

    await it('accepts a condition still being filled in, which never holds', async () => {
      const unpicked = [
        { type: 'flag-is', flag: '', equals: true },
        { flag: '' },
        { type: 'counter', flag: '', op: '≥', value: 1 },
        { type: 'has-item', itemId: '' },
        { type: 'not', of: { type: 'flag-is', flag: '' } },
        { type: 'any', of: [{ type: 'has-item', itemId: '' }] },
        { type: 'comes-along', entityId: '' },
        { type: 'comes-along', entityId: '', equals: false },
        { type: 'answered', askedBy: { kind: 'thing', id: '' }, askId: '', optionId: '' },
        { type: 'answered', askedBy: { kind: 'thing', id: 'ann' }, askId: 'q', optionId: '' },
      ]
      for (const condition of unpicked) {
        expect(isCondition(condition)).toBe(false)
        expect(isDraftCondition(condition)).toBe(true)
        expect(evaluateCondition(condition, state)).toBe(false)
      }
      for (const broken of [{ type: 'flag-is' }, { type: 'later', flag: '' }, { flag: '', extra: 1 }, null]) {
        expect(isDraftCondition(broken)).toBe(false)
      }
    })

    await it('asks about a person, for the yes and for the no', async () => {
      for (const [type, list] of [
        ['comes-along', 'friends'],
        ['talked-to', 'talkedTo'],
      ]) {
        const ann = { type, entityId: 'ann' }
        const not = { ...ann, equals: false }
        const answers = (people?: string[]) =>
          [ann, not, { type: 'not', of: ann }, { type: 'all', of: [{ flag: 'key' }, not] }].map((condition) =>
            evaluateCondition(condition, { ...state, [list]: people }),
          )
        expect(answers(['ann'])).toStrictEqual([true, false, false, false])
        expect(answers(['ben'])).toStrictEqual([false, true, true, true])
        expect(answers()).toStrictEqual([false, true, true, true])
        expect(isCondition({ ...ann, equals: 'yes' })).toBe(false)
        expect(isCondition({ ...ann, extra: 1 })).toBe(false)
        expect(isDraftCondition({ ...ann, entityId: '' })).toBe(true)
      }
    })

    await it('asks about a task, for the yes and for the no', async () => {
      const done = { type: 'task-done', taskId: 'fish' }
      const answers = (doneTasks?: string[]) =>
        [done, { ...done, equals: false }].map((condition) => evaluateCondition(condition, { ...state, doneTasks }))
      expect(answers(['fish'])).toStrictEqual([true, false])
      expect(answers(['crown'])).toStrictEqual([false, true])
      expect(answers()).toStrictEqual([false, true])
      expect(isCondition({ ...done, extra: 1 })).toBe(false)
      expect([isCondition({ ...done, taskId: '' }), isDraftCondition({ ...done, taskId: '' })]).toStrictEqual([
        false,
        true,
      ])
    })

    await it('asks what was answered, or whether nobody has asked yet', async () => {
      const yes = { type: 'answered', askedBy: { kind: 'thing', id: 'ann' }, askId: 'q', optionId: 'yes' }
      const answers = (...given: string[]) =>
        [yes, { ...yes, optionId: 'no' }, { ...yes, optionId: null }].map((condition) =>
          evaluateCondition(condition, { ...state, answers: given.length > 0 ? { 'thing/ann/q': given } : {} }),
        )
      expect(answers('yes')).toStrictEqual([true, false, false])
      expect(answers('no')).toStrictEqual([false, true, false])
      expect(answers('yes', 'no')).toStrictEqual([true, true, false])
      expect(answers()).toStrictEqual([false, false, true])
      expect(evaluateCondition({ ...yes, optionId: null }, state)).toBe(true)
      for (const askedBy of [
        { kind: 'map', id: 'm' },
        { kind: 'placement', id: 'p' },
        { kind: 'routine', id: 'r', state: 's' },
        'ann',
      ]) {
        expect(isDraftCondition({ ...yes, askedBy })).toBe(false)
      }
      expect([isCondition({ ...yes, extra: 1 }), isCondition({ ...yes, optionId: undefined })]).toStrictEqual([
        false,
        false,
      ])
    })

    await it('asks how many play, and one plays where nobody says how many', async () => {
      const two = { type: 'players', atLeast: 2 }
      const answers = (playing?: number) =>
        [two, { ...two, equals: false }, { type: 'not', of: two }, { ...two, atLeast: 3 }].map((condition) =>
          evaluateCondition(condition, { ...state, playing }),
        )
      expect(answers(2)).toStrictEqual([true, false, false, false])
      expect(answers(4)).toStrictEqual([true, false, false, true])
      expect(answers(1)).toStrictEqual([false, true, true, false])
      expect(answers()).toStrictEqual(answers(1))
      for (const atLeast of [0, -1, 1.5, '2', null, undefined]) {
        expect([atLeast, isDraftCondition({ ...two, atLeast })]).toStrictEqual([atLeast, false])
      }
      expect([isCondition({ ...two, equals: 1 }), isCondition({ ...two, extra: 1 })]).toStrictEqual([false, false])
    })

    await it('asks how many coins there are', async () => {
      const five = { type: 'has-gold', amount: 5 }
      const answers = (gold: number) =>
        [five, { ...five, equals: false }, { type: 'not', of: five }].map((condition) =>
          evaluateCondition(condition, { ...state, gold }),
        )
      expect([answers(4), answers(5), answers(6)]).toStrictEqual([
        [false, true, true],
        [true, false, false],
        [true, false, false],
      ])
      for (const amount of [0, -1, 1.5, '5', null, undefined]) {
        expect([amount, isDraftCondition({ ...five, amount })]).toStrictEqual([amount, false])
      }
      expect([isCondition({ ...five, equals: 1 }), isCondition({ ...five, extra: 1 })]).toStrictEqual([false, false])
    })

    await it('allows one nesting level only', async () => {
      const leaf = { type: 'flag-is', flag: 'key' }
      expect(isCondition({ type: 'all', of: [leaf] })).toBe(true)
      expect(isCondition({ type: 'all', of: [{ type: 'any', of: [leaf] }] })).toBe(false)
      expect(isCondition({ type: 'not', of: { type: 'not', of: leaf } })).toBe(false)
      expect(evaluateCondition({ type: 'not', of: { type: 'not', of: leaf } }, state)).toBe(false)
    })

    await it('never matches a shape it does not know, even under not', async () => {
      expect(evaluateCondition({ type: 'moon-phase' }, state)).toBe(false)
      expect(evaluateCondition({ flag: 'key', extra: 1 }, state)).toBe(false)
      expect(evaluateCondition({ type: 'not', of: { type: 'moon-phase' } }, state)).toBe(false)
      expect(evaluateCondition(undefined, state)).toBe(false)
      expect(evaluateCondition(null, state)).toBe(false)
      expect(evaluateCondition('key', state)).toBe(false)
    })

    await it('rejects a counter with a bad operator or a non-finite value', async () => {
      expect(isCondition({ type: 'counter', flag: 'n', op: '~', value: 1 })).toBe(false)
      expect(isCondition({ type: 'counter', flag: 'n', op: '=', value: Number.NaN })).toBe(false)
    })
  })
}
