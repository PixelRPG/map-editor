import { describe, expect, it } from '@gjsify/unit'

import { matchOf, searchedText, typedWords, WordMatch } from './find-words.ts'

const match = (text: string, typed: string) => matchOf(searchedText(text), typedWords(typed))

export default async () => {
  await describe('finding words', async () => {
    await it('finds a word from its start, never from its middle', async () => {
      expect(match('Old stone', 'sto')).toBe(WordMatch.Part)
      expect(match('Stein', 'ei')).toBe(null)
      expect(match('My friend', 'end')).toBe(null)
    })

    await it('wants every word that was typed, in any order', async () => {
      expect(match('The bridge is broken', 'broken bridge')).toBe(WordMatch.Has)
      expect(match('The bridge is new', 'broken bridge')).toBe(null)
    })

    await it('finds an umlaut as people type it', async () => {
      for (const typed of ['Brücke', 'brucke', 'bruecke', 'Brü', 'BRU', 'brue']) {
        expect(match('Alte Brücke', typed) !== null).toBe(true)
      }
      expect(match('Bruecke', 'brü')).toBe(WordMatch.Begins)
      expect(match('Große Straße', 'grosse strasse')).toBe(WordMatch.Whole)
      expect(match('Café', 'cafe')).toBe(WordMatch.Whole)
    })

    await it('takes the dots for meant where somebody types them', async () => {
      expect(match('Bruder', 'brü')).toBe(null)
    })

    await it('knows a letter with its dots beside it', async () => {
      expect(match('Tu\u0308r', 'tür')).toBe(WordMatch.Whole)
    })

    await it('says which fits best', async () => {
      const order = ['Tom', 'Tom Cat', 'Old Tom', 'Tomato soup', 'Old tomato'].map((text) => match(text, 'tom'))
      expect(order).toStrictEqual([WordMatch.Whole, WordMatch.First, WordMatch.Has, WordMatch.Begins, WordMatch.Part])
    })

    await it('finds nothing for no word', async () => {
      expect(match('Tom', ' - ')).toBe(null)
    })
  })
}
