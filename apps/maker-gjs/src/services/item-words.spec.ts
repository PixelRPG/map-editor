import { describe, expect, it } from '@gjsify/unit'
import type { ActionData } from '@pixelrpg/engine'

import { withWordsOn, wordsOn } from './item-words.ts'

const HEAL: ActionData = { id: 'heal', type: 'heal', amount: 1 }

export default async () => {
  await describe('what is written on an item', async () => {
    await it('is the text its use begins with', async () => {
      const letter = withWordsOn([], 'Come at noon.', 'text')
      expect(letter).toStrictEqual([{ id: 'text', type: 'show-text', text: 'Come at noon.' }])
      expect(wordsOn(letter)).toBe('Come at noon.')
      expect(withWordsOn([], ' ', 'text')).toStrictEqual([])
    })

    await it('keeps its place and its id when it changes, and goes once no language has words', async () => {
      const both: ActionData[] = [{ id: 'a', type: 'show-text', text: { en: 'Old', de: 'Alt' } }, HEAL]
      const text = { en: 'New', de: 'Alt' }
      expect(withWordsOn(both, text, 'b')).toStrictEqual([{ id: 'a', type: 'show-text', text }, HEAL])
      expect(withWordsOn(both, { en: '', de: 'Alt' }, 'b')).toHaveLength(2)
      expect(withWordsOn(both, { en: '', de: ' ' }, 'b')).toStrictEqual([HEAL])
    })

    await it('comes before all that the item does, also when that was there first', async () => {
      const said: ActionData = { id: 'a', type: 'show-text', text: 'Hi', speaker: 'Ann' }
      for (const first of [HEAL, said]) {
        expect(wordsOn([first])).toBe(undefined)
        expect(withWordsOn([first], 'Drink me', 'b')).toStrictEqual([
          { id: 'b', type: 'show-text', text: 'Drink me' },
          first,
        ])
      }
    })
  })
}
