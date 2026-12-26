import { describe, expect, it } from '@gjsify/unit'

import type { LocalizedText, TextLanguages } from './LocalizedText.ts'
import {
  gameNamed,
  isCalled,
  type Named,
  nameText,
  speakerCalled,
  speakerChosen,
  withGameNames,
  withNameText,
  withTypedName,
} from './NameText.ts'

const ENGLISH: TextLanguages = { default: 'en', others: ['de'], plain: 'en' }
/** Begun in English, and by now German comes first. */
const SWAPPED: TextLanguages = { default: 'de', others: ['en'], plain: 'en' }

const again = (named: Named, languages: TextLanguages) =>
  withNameText(named, nameText(named, languages), languages) as Named

export default async () => {
  await describe('a name in several languages', async () => {
    await it('is a plain string until somebody writes a second one', async () => {
      expect(nameText({ name: 'Holm' }, ENGLISH)).toBe('Holm')
      expect(nameText({ name: 'Holm', names: {} }, ENGLISH)).toBe('Holm')
      expect(withNameText({ name: 'Holm' }, 'Pell', ENGLISH)).toStrictEqual({ name: 'Pell' })
      expect(withNameText({ name: 'Mill', names: { de: 'Mühle' } }, 'Mill', ENGLISH)).toStrictEqual({ name: 'Mill' })
    })

    await it('keeps the first language where an older app reads it', async () => {
      const named = withNameText({ id: 'm', name: 'Mill' }, { en: 'Mill', de: 'Mühle' }, ENGLISH)
      expect(named).toStrictEqual({ id: 'm', name: 'Mill', names: { de: 'Mühle' } } as never)
      expect(nameText(named, ENGLISH)).toStrictEqual({ en: 'Mill', de: 'Mühle' })
    })

    await it('keeps the others when an older app gives it another name', async () => {
      expect(nameText({ name: 'Tower', names: { de: 'Mühle' } }, ENGLISH)).toStrictEqual({ en: 'Tower', de: 'Mühle' })
      const swapped = { name: 'Turm', names: { en: 'Mill', de: 'Mühle' } }
      expect(nameText(swapped, SWAPPED)).toStrictEqual({ en: 'Mill', de: 'Turm' })
    })

    await it('loses no word when another language becomes the first, and back', async () => {
      const text = { en: 'Mill', de: 'Mühle' }
      const start: Named = withNameText({ name: 'Mill' }, text, ENGLISH)
      expect(nameText(start, SWAPPED)).toStrictEqual(text)
      const german = again(start, SWAPPED)
      expect(german.name).toBe('Mühle')
      expect(nameText(german, SWAPPED)).toStrictEqual(text)
      expect(nameText(german, ENGLISH)).toStrictEqual(text)
      expect(again(german, ENGLISH)).toStrictEqual(start)
    })

    await it('takes a typed name for the first language', async () => {
      const before = { name: 'Mill', names: { de: 'Mühle' } }
      expect(withTypedName({ ...before }, before, 'Tower', ENGLISH)).toStrictEqual({
        name: 'Tower',
        names: { de: 'Mühle' },
      })
      const typed = withTypedName({ name: 'Turm' } as Named, { name: 'Mill' }, 'Turm', SWAPPED)
      expect(nameText(typed, SWAPPED)).toStrictEqual({ en: 'Mill', de: 'Turm' })
      expect(typed.name).toBe('Turm')
    })

    await it('ignores what is no word of a language', async () => {
      expect(nameText({ name: 'Mill', names: { de: 3, 'x y': 'Z' } as never }, ENGLISH)).toBe('Mill')
    })

    await it('is known in every language', async () => {
      const mill = { name: 'Mill', names: { de: 'Mühle' } }
      expect(['Mill', 'Mühle', 'Tower'].map((words) => isCalled(mill, words))).toStrictEqual([true, true, false])
    })
  })

  await describe('the name of a game', async () => {
    await it('has its other languages in the properties', async () => {
      const properties = withGameNames(
        { author: 'A', 'gameTitle.fr': 'Vieux' },
        { name: 'Treasure', names: { de: 'Schatz' } },
      )
      expect(properties).toStrictEqual({ author: 'A', 'gameTitle.de': 'Schatz' })
      expect(gameNamed({ name: 'Treasure', properties })).toStrictEqual({ name: 'Treasure', names: { de: 'Schatz' } })
      expect(nameText(gameNamed({ name: 'Treasure' }), ENGLISH)).toBe('Treasure')
    })
  })

  await describe('who speaks, after the name got other words', async () => {
    const called = (speaker: LocalizedText, before: LocalizedText, after: LocalizedText) =>
      speakerCalled(speaker, before, after, ENGLISH)

    await it('speaks in the new language too', async () => {
      expect(called('Baker', 'Baker', { en: 'Baker', de: 'Bäcker' })).toStrictEqual({ en: 'Baker', de: 'Bäcker' })
      expect(
        called({ en: 'Baker', de: 'Bäcker' }, { en: 'Baker', de: 'Bäcker' }, { en: 'Baker', de: 'Müller' }),
      ).toStrictEqual({
        en: 'Baker',
        de: 'Müller',
      })
    })

    await it('keeps words somebody wrote for the speaker alone', async () => {
      const own = { en: 'Baker', de: 'Der Bäcker' }
      expect(called(own, 'Baker', { en: 'Baker', de: 'Bäcker' })).toStrictEqual(own)
      expect(called('Voice', 'Baker', { en: 'Baker', de: 'Bäcker' })).toBe('Voice')
    })

    await it('is the whole of whoever is chosen to speak, and leaves words of another kind', async () => {
      const [mill, moon, tom] = [{ en: 'Miller', de: 'Müller' }, { en: 'Moon', de: 'Mond' }, 'Tom']
      const people = [mill, moon, tom]
      const write = (before: LocalizedText | undefined, next: LocalizedText, all: LocalizedText[] = people) =>
        speakerChosen(before, next, all, ENGLISH)
      expect(write(undefined, 'Miller')).toStrictEqual(mill)
      // Written in the second language first.
      expect(write(undefined, { de: 'Mond' })).toStrictEqual({ de: 'Mond', en: 'Moon' })
      expect(write(mill, { ...mill, en: 'Moon' })).toStrictEqual(moon)
      expect(write(mill, { ...mill, en: 'Tom' })).toStrictEqual({ en: 'Tom' })
      expect(write({ en: 'A voice', de: 'Jemand' }, { en: 'Moon', de: 'Jemand' })).toStrictEqual({
        en: 'Moon',
        de: 'Jemand',
      })
      expect(write(undefined, 'Nobody')).toBe('Nobody')
      expect(write(undefined, 'Tom')).toBe('Tom')
      // Two of one name: which of them speaks is open, unless both are called the same everywhere.
      expect(write(undefined, 'Moon', [moon, { en: 'Moon', de: 'Luna' }])).toBe('Moon')
      expect(write(undefined, 'Moon', [moon, { ...moon }])).toStrictEqual(moon)
    })
  })
}
