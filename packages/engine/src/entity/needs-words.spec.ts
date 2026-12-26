import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityState } from '../types/data/EntityDefinition.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { needsWords, saysNothing } from './needs-words.ts'

const EMPTY = { type: 'dialogue', lines: ['', { en: ' ' }] }
const BUTTON = { type: 'trigger', on: 'action-button' }
const list = (...actions: unknown[]) => ({ type: 'actions', actions })

export default async () => {
  await describe('who still needs words', async () => {
    const needs = (components: unknown[], states: unknown[] = []) =>
      needsWords({ components: components as ComponentData[], states: states as EntityState[] })

    await it('is whoever has a place for words and none in it', async () => {
      expect(needs([EMPTY, BUTTON])).toBe(true)
      expect(needs([{ type: 'dialogue', lines: [] }, BUTTON, list()])).toBe(true)
    })

    await it('is nobody who speaks, now or later, or was never meant to', async () => {
      expect(needs([{ type: 'dialogue', lines: ['', 'Hi'] }, BUTTON])).toBe(false)
      const later = { id: 'later', when: 'manual', components: [list({ id: 's', type: 'show-text', text: 'Now' })] }
      expect(needs([EMPTY, BUTTON], [later])).toBe(false)
      expect(needs([BUTTON])).toBe(false)
    })

    await it('is nobody a press on whom does something else, or whom nobody can press', async () => {
      expect(needs([EMPTY, BUTTON, list({ id: 'g', type: 'change-gold', amount: 1 })])).toBe(false)
      expect(needs([EMPTY, BUTTON, { type: 'inn', price: 5 }])).toBe(false)
      expect(needs([EMPTY, BUTTON, { type: 'hostile' }])).toBe(false)
      expect(needs([EMPTY, BUTTON, { type: 'hostile', behaviour: 'stationary' }])).toBe(false)
      expect(needs([EMPTY])).toBe(false)
      expect(needs([EMPTY, { type: 'trigger', on: 'defeated' }])).toBe(false)
    })
  })

  await describe('a step without words', async () => {
    const say = (text: unknown) => ({ id: String(text), type: 'show-text', text }) as ActionData
    const silent = (...steps: ActionData[]) => steps.map((step) => saysNothing(step, steps))

    await it('is the first empty line of a list that says nothing at all', async () => {
      expect(silent(say(''))).toStrictEqual([true])
      expect(silent({ id: 'g', type: 'change-gold', amount: 1 }, say({ en: ' ' }), say(''))).toStrictEqual([
        false,
        true,
        false,
      ])
    })

    await it('is none beside words, as in a talk of its own', async () => {
      expect(silent(say(''), say('Hi'))).toStrictEqual([false, false])
      expect(silent({ id: 'g', type: 'change-gold', amount: 1 })).toStrictEqual([false])
    })
  })
}
