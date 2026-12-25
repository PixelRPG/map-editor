import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, isActionData } from '@pixelrpg/engine'

import { wordsByCondition } from './other-words.model.ts'

const HAS_BELL = { type: 'has-item', itemId: 'bell' } as const
const textsOf = (list: readonly ActionData[] = []) => list.map((a) => (a as { text?: unknown }).text)

export default async () => {
  await describe('Say something else when…', async () => {
    await it('keeps every line that was typed, and who says it, for "Otherwise"', async () => {
      const lines = ['Where is my bell?', '', { en: 'Please!', de: 'Bitte!' }]
      const block = wordsByCondition({ lines, speaker: 'Granny' }, [], HAS_BELL)
      expect(textsOf(block.otherwise)).toStrictEqual(['Where is my bell?', { en: 'Please!', de: 'Bitte!' }])
      expect(textsOf(block.then)).toStrictEqual([''])
      const speakers = [...block.then, ...(block.otherwise ?? [])].map((a) => (a as { speaker?: unknown }).speaker)
      expect(speakers).toStrictEqual(['Granny', 'Granny', 'Granny'])
      expect(isActionData(block)).toBe(true)
    })

    await it('has a place for both before anything was typed', async () => {
      const block = wordsByCondition({ lines: [''] }, [], HAS_BELL)
      expect([textsOf(block.then), textsOf(block.otherwise)]).toStrictEqual([[''], ['']])
      expect('speaker' in block.then[0]).toBe(false)
    })

    await it('takes no id the list has', async () => {
      const held = { id: 'show-text-1', type: 'show-text', text: 'Bye' } as ActionData
      const block = wordsByCondition({ lines: ['Hello'] }, [held], HAS_BELL)
      const ids = [held.id, block.id, block.then[0].id, block.otherwise?.[0].id]
      expect(new Set(ids).size).toBe(4)
    })
  })
}
