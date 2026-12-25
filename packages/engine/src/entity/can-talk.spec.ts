import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityState } from '../types/data/EntityDefinition.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { definitionCanTalk } from './can-talk.ts'

const say = (text: unknown) => ({ id: 's', type: 'show-text', text })
const list = (...actions: unknown[]) => ({ type: 'actions', actions }) as ComponentData
const call = (routineId: string) => ({ id: 'c', type: 'call-routine', routineId })
const routines = [
  { id: 'greet', name: 'Greet', actions: [call('ring'), say('Hello')] },
  { id: 'ring', name: 'Ring', actions: [call('ring')] },
] as unknown as RoutineDefinition[]

export default async () => {
  await describe('who can be talked to', async () => {
    const talks = (components: unknown[], states?: unknown[]) =>
      definitionCanTalk({ components: components as ComponentData[], states: states as EntityState[] }, routines)

    await it('is everybody who says, asks or sells something', async () => {
      expect(talks([{ type: 'dialogue', lines: ['', { en: '', de: 'Hallo' }] }])).toBe(true)
      expect(talks([list({ id: 'r', type: 'repeat', times: 2, actions: [say('Hi')] })])).toBe(true)
      expect(talks([list({ id: 'q', type: 'ask', prompt: '?', options: [] })])).toBe(true)
      expect(talks([list(call('greet'))])).toBe(true)
      expect(talks([{ type: 'shop', stock: [] }])).toBe(true)
      expect(talks([], [{ id: 'later', when: 'manual', components: [list(say('Now'))] }])).toBe(true)
    })

    await it('is no enemy who comes running, but one who stands or walks a round', async () => {
      const words = { type: 'dialogue', lines: ['Halt!'] }
      const canTalk = (behaviour?: string) => talks([words, { type: 'hostile', behaviour }])
      expect(['stationary', 'patrol', 'chase', undefined].map(canTalk)).toStrictEqual([true, true, false, false])
    })

    await it('is nobody without a word, nor somebody who only speaks when defeated', async () => {
      expect(talks([{ type: 'dialogue', lines: ['', ' '] }])).toBe(false)
      expect(talks([list({ id: 'g', type: 'change-gold', amount: 5 }, say({ en: '' }), call('ring'))])).toBe(false)
      expect(talks([{ type: 'trigger', on: 'defeated' }, list(say('Ouch'))])).toBe(false)
    })
  })
}
