import { describe, expect, it } from '@gjsify/unit'

import { findAmong, matchOf, meantWords, searchedText, typedWords, WordMatch } from './find-words.ts'

const match = (text: string, typed: string) => matchOf(searchedText(text), typedWords(typed))

export default async () => {
  await describe('finding words', async () => {
    await it('finds a word from its start, never from its middle', async () => {
      expect(match('Old stone', 'sto')).toBe(WordMatch.Part)
      expect(match('Stein', 'ei')).toBe(null)
      expect(match('My friend', 'end')).toBe(null)
    })

    await it('hands out a list with what is called just so first, and forgives a slip', async () => {
      const find = findAmong(['Türkis', 'Alte Tür', 'Haus', 'Tür'])
      expect(find('')).toStrictEqual([0, 1, 2, 3])
      expect(find('tür')).toStrictEqual([1, 3, 0])
      expect(find('Huas')).toStrictEqual([2])
      expect([find('Baum'), find('…')]).toStrictEqual([[], []])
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

    const meant = (typed: string, ...texts: string[]) => {
      const searched = texts.map(searchedText)
      const words = meantWords(typedWords(typed), searched)
      return words && texts.filter((_text, i) => matchOf(searched[i], words) !== null)
    }

    await it('forgives one letter too many, too few, wrong or in the wrong place', async () => {
      for (const typed of ['Brückke', 'Brcke', 'Brügke', 'Brükce', 'bruekce', 'rücke'])
        expect(meant(typed, 'Alte Brücke', 'Baum')).toStrictEqual(['Alte Brücke'])
      expect(meant('Brügge', 'Alte Brücke', 'Baum')).toBe(null)
    })

    await it('forgives a slip in a word that is still being typed', async () => {
      expect(meant('Schmet', 'Schnee', 'Schmetterling')).toBe(null)
      expect(meant('Shmet', 'Schnee', 'Schmetterling')).toStrictEqual(['Schmetterling'])
      // A whole word one slip away is meant before the beginning of a longer one.
      expect(meant('Baun', 'Baum', 'Baumhaus', 'Bauernhof')).toStrictEqual(['Baum', 'Baumhaus'])
    })

    await it('takes a short word as it is', async () => {
      expect(meant('Tür', 'Tier', 'Tor')).toBe(null)
      expect(meant('Hnd', 'Hund')).toBe(null)
    })

    await it('forgives the word with the slip and keeps the others', async () => {
      expect(meant('alte Brükce', 'Alte Brücke', 'Neue Brücke')).toStrictEqual(['Alte Brücke'])
      expect(meant('alte Xylofon', 'Alte Brücke')).toBe(null)
    })
  })
}
