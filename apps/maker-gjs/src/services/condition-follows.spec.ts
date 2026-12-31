import type { Condition, ConditionLeaf, CounterOperator } from '@pixelrpg/engine'
import { evaluateCondition } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { follows } from './condition-follows.ts'

const has = (itemId: string, qty?: number): ConditionLeaf => ({ type: 'has-item', itemId, ...(qty && { qty }) })
const is = (flag: string, equals?: boolean): ConditionLeaf => ({ flag, ...(equals !== undefined && { equals }) })
const not = (of: ConditionLeaf): Condition => ({ type: 'not', of })
const all = (...of: ConditionLeaf[]): Condition => ({ type: 'all', of })
const any = (...of: ConditionLeaf[]): Condition => ({ type: 'any', of })
const met = (equals?: boolean): ConditionLeaf => ({
  type: 'talked-to',
  entityId: 'omar',
  ...(equals === false && { equals }),
})
const OPERATORS: CounterOperator[] = ['=', '≠', '<', '≤', '>', '≥']

export default async () => {
  await describe('What follows from a condition', async () => {
    await it('is the same one, however it is written', async () => {
      expect(follows(is('gate'), { type: 'flag-is', flag: 'gate', equals: true })).toBe(true)
      expect(follows(not(met()), met(false))).toBe(true)
      expect(follows(is('gate'), is('lamp'))).toBe(false)
      expect(follows(met(), met(false))).toBe(false)
    })

    await it('is one that asks for less', async () => {
      expect(follows(has('jug'), all(has('jug'), is('gate')))).toBe(true)
      expect(follows(all(has('jug'), is('gate')), has('jug'))).toBe(false)
      expect(follows(has('jug', 2), has('jug', 3))).toBe(true)
      expect(follows(has('jug', 3), has('jug', 2))).toBe(false)
      expect(follows(not(has('jug', 3)), not(has('jug', 2)))).toBe(true)
      expect(follows({ type: 'has-gold', amount: 5 }, { type: 'has-gold', amount: 9 })).toBe(true)
      expect(follows(any(has('jug'), is('gate')), is('gate'))).toBe(true)
      expect(follows(any(has('jug'), is('gate')), any(is('gate'), has('jug', 2)))).toBe(true)
      expect(follows(is('gate'), any(is('gate'), has('jug')))).toBe(false)
      expect(follows(not(is('gate', false)), is('gate'))).toBe(true)
    })

    await it('is not what only the story makes so', async () => {
      expect(follows(is('sold the jug'), all(is('needs oil'), is('sold the oil', false)))).toBe(false)
      expect(follows(is('gate', false), not(is('gate')))).toBe(false)
    })

    await it('is nothing where one of them is not filled in', async () => {
      expect(follows(all(), is('gate'))).toBe(false)
      expect(follows(is('gate'), any())).toBe(false)
      expect(follows(has(''), has(''))).toBe(false)
    })

    await it('is never said of two counts that disagree for some number', async () => {
      const wrong: string[] = []
      let found = 0
      for (const a of OPERATORS) {
        for (const b of OPERATORS) {
          for (const value of [1, 2, 3]) {
            const above: Condition = { type: 'counter', flag: 'sheep', op: a, value: 2 }
            const below: Condition = { type: 'counter', flag: 'sheep', op: b, value }
            if (!follows(above, below)) continue
            found++
            const holds = (condition: Condition, sheep: number) =>
              evaluateCondition(condition, { flags: { sheep }, bag: {}, gold: 0 })
            const numbers = [0, 1, 1.5, 2, 2.5, 3, 4]
            if (numbers.some((n) => holds(below, n) && !holds(above, n))) wrong.push(`${a} 2 from ${b} ${value}`)
          }
        }
      }
      expect(wrong).toStrictEqual([])
      expect(found).toBeGreaterThan(20)
    })
  })
}
