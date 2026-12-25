import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, textLanguages } from '@pixelrpg/engine'

import { withWordsOn, wordsOn } from './item-words.ts'

const EN = textLanguages({ languages: { default: 'en', others: ['de'] } })
const HEAL: ActionData = { id: 'heal', type: 'heal', amount: 1 }

export default async () => {
  await describe('what is written on an item', async () => {
    await it('is the text its use begins with', async () => {
      const letter = withWordsOn([], 'Come at noon.', EN, 'text')
      expect(letter).toStrictEqual([{ id: 'text', type: 'show-text', text: 'Come at noon.' }])
      expect(wordsOn(letter, EN)).toBe('Come at noon.')
      expect(withWordsOn([], ' ', EN, 'text')).toStrictEqual([])
    })

    await it('changes in the default language only, and goes when it is empty', async () => {
      const both: ActionData[] = [{ id: 'a', type: 'show-text', text: { en: 'Old', de: 'Alt' } }, HEAL]
      expect(withWordsOn(both, 'New', EN, 'b')).toStrictEqual([
        { id: 'a', type: 'show-text', text: { en: 'New', de: 'Alt' } },
        HEAL,
      ])
      expect(withWordsOn(both, '', EN, 'b')).toStrictEqual([HEAL])
    })

    await it('is not what somebody says, nor what comes after something else', async () => {
      expect(wordsOn([{ id: 'a', type: 'show-text', text: 'Hi', speaker: 'Ann' }], EN)).toBe(null)
      expect(wordsOn([HEAL, { id: 'a', type: 'show-text', text: 'Hi' }], EN)).toBe(null)
      expect(wordsOn([], EN)).toBe('')
    })
  })
}
