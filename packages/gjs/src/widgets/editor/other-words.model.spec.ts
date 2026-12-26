import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, isActionData } from '@pixelrpg/engine'

import { asPlainWords, withOtherWords } from './other-words.model.ts'

const HAS_BELL = { type: 'has-item', itemId: 'bell' } as const
const textsOf = (list: readonly ActionData[] = []) => list.map((a) => (a as { text?: unknown }).text)

export default async () => {
  await describe('Say something else when…', async () => {
    await it('keeps every line that was typed, and who says it, for "Otherwise"', async () => {
      const lines = ['Where is my bell?', '', { en: 'Please!', de: 'Bitte!' }]
      const [block] = withOtherWords({ lines, speaker: 'Granny' }, [], HAS_BELL)
      expect(textsOf(block.otherwise)).toStrictEqual(['Where is my bell?', { en: 'Please!', de: 'Bitte!' }])
      expect(textsOf(block.then)).toStrictEqual([''])
      const speakers = [...block.then, ...(block.otherwise ?? [])].map((a) => (a as { speaker?: unknown }).speaker)
      expect(speakers).toStrictEqual(['Granny', 'Granny', 'Granny'])
      expect(isActionData(block)).toBe(true)
    })

    await it('has a place for both before anything was typed', async () => {
      const [block] = withOtherWords({ lines: [''] }, [], HAS_BELL)
      expect([textsOf(block.then), textsOf(block.otherwise)]).toStrictEqual([[''], ['']])
      expect('speaker' in block.then[0]).toBe(false)
    })

    await it('takes no id the list has', async () => {
      const held = { id: 'show-text-1', type: 'show-text', text: 'Bye' } as ActionData
      const [block] = withOtherWords({ lines: ['Hello'] }, [held], HAS_BELL)
      const ids = [held.id, block.id, block.then[0].id, block.otherwise?.[0].id]
      expect(new Set(ids).size).toBe(4)
    })

    await it('takes the question along that belonged to the words, with its answers, and leaves what comes after', async () => {
      const ask = {
        id: 'ask-1',
        type: 'ask',
        prompt: 'Will you help me?',
        options: [
          { id: 'yes', label: 'Yes', actions: [{ id: 'thanks', type: 'show-text', text: 'Thank you!' }] },
          { id: 'no', label: 'No', actions: [] },
        ],
      } as ActionData
      const gift = { id: 'gift', type: 'give-item', itemId: 'bell', qty: 1 } as ActionData
      const bye = { id: 'bye', type: 'set-flag', flag: 'met', value: true } as ActionData
      const [block, ...rest] = withOtherWords({ lines: ['Hello'] }, [gift, ask, bye], HAS_BELL)
      expect(block.otherwise?.slice(1)).toStrictEqual([gift, ask])
      expect(rest).toStrictEqual([bye])
      const [only] = withOtherWords({ lines: [''] }, [ask], HAS_BELL)
      expect(only.otherwise).toStrictEqual([ask])
    })

    await it('takes a question along whose answer asks another one', async () => {
      const swim = { id: 'swim', type: 'ask', prompt: 'Can you swim?', options: [] } as unknown as ActionData
      const help = {
        id: 'help',
        type: 'ask',
        prompt: 'Help me?',
        options: [{ id: 'yes', label: 'Yes', actions: [swim] }],
      } as ActionData
      const [block, ...rest] = withOtherWords({ lines: ['Hello'] }, [help], HAS_BELL)
      expect(rest).toStrictEqual([])
      expect(block.otherwise?.at(-1)).toStrictEqual(help)
    })

    await it('leaves a question outside that would nest too deep in there', async () => {
      let deep = { id: 'ask', type: 'ask', prompt: '', options: [] } as unknown as ActionData
      for (let i = 0; i < 7; i++) deep = { id: `r${i}`, type: 'repeat', times: 1, actions: [deep] } as ActionData
      const after = { id: 'after', type: 'show-text', text: 'Bye' } as ActionData
      const [block, ...rest] = withOtherWords({ lines: ['Hello'] }, [deep, after], HAS_BELL)
      expect(block.otherwise?.length).toBe(1)
      expect(rest).toStrictEqual([deep, after])
    })

    await it('finds the way back to plain words, with what happens after them', async () => {
      const words = { lines: ['Hello', { en: 'Please!', de: 'Bitte!' }], speaker: 'Granny' }
      const bye = { id: 'bye', type: 'set-flag', flag: 'met', value: true } as ActionData
      const [block, ...rest] = withOtherWords(words, [bye], HAS_BELL)
      expect(asPlainWords([...(block.otherwise ?? []), ...rest])).toStrictEqual({ words, actions: [bye] })
    })

    await it('keeps the list where plain words cannot say the same', async () => {
      const line = (id: string, more: object = {}) => ({ id, type: 'show-text', text: id, ...more }) as ActionData
      expect(asPlainWords([])).toBe(null)
      expect(asPlainWords([line('a', { speaker: 'Ann' }), line('b', { speaker: 'Bob' })])).toBe(null)
      expect(asPlainWords([line('a', { once: true })])).toBe(null)
    })
  })
}
