import { describe, expect, it } from '@gjsify/unit'

import {
  isLocalizedText,
  languagesError,
  localesOfText,
  newText,
  ownText,
  resolveText,
  textLanguages,
  withLocaleText,
} from './LocalizedText.ts'

const EN = textLanguages({ languages: { default: 'en', others: ['de'] } })
/** The game's words are English, and German became the default later. */
const SWAPPED = textLanguages({ languages: { default: 'de', others: ['en'] }, plainTextLanguage: 'en' })

export default async () => {
  await describe('resolveText', async () => {
    await it('passes a plain string through for any locale', async () => {
      expect(resolveText('hello', 'de', 'en')).toBe('hello')
    })

    await it('picks the requested locale, then its bare language, then the default, then the first entry', async () => {
      const text = { en: 'Hello', de: 'Hallo' }
      expect(resolveText(text, 'de', 'en')).toBe('Hallo')
      expect(resolveText(text, 'de-AT', 'en')).toBe('Hallo')
      expect(resolveText(text, 'fr', 'en')).toBe('Hello')
      expect(resolveText({ de: 'Hallo' }, 'fr', 'en')).toBe('Hallo')
      expect(resolveText({}, 'fr', 'en')).toBe('')
      expect(resolveText(undefined, 'en', 'en')).toBe('')
    })

    await it('does not read inherited keys', async () => {
      expect(resolveText({ de: 'Hallo' }, 'constructor', 'en')).toBe('Hallo')
    })
  })

  await describe('withLocaleText', async () => {
    await it('keeps a plain string plain when edited in the default language', async () => {
      expect(withLocaleText('Hi', 'en', 'Hey', EN)).toBe('Hey')
    })

    await it('upgrades a plain string to a map when another language is written', async () => {
      expect(withLocaleText('Hi', 'de', 'Hallo', EN)).toStrictEqual({ en: 'Hi', de: 'Hallo' })
    })

    await it('keeps old words in their language after another one became the default', async () => {
      expect(withLocaleText('Hi', 'de', 'Hallo', SWAPPED)).toStrictEqual({ en: 'Hi', de: 'Hallo' })
      expect(withLocaleText('Hi', 'en', 'Hey', SWAPPED)).toBe('Hey')
    })

    await it('never writes a plain string that would mean another language', async () => {
      expect(newText('Hallo', SWAPPED)).toStrictEqual({ de: 'Hallo' })
      expect(newText('Hi', EN)).toBe('Hi')
      expect(withLocaleText(undefined, 'de', 'Hallo', EN)).toStrictEqual({ de: 'Hallo' })
      // An untouched line of a new sign: English must not come out as an empty page.
      expect(withLocaleText('', 'de', 'Hallo', SWAPPED)).toStrictEqual({ de: 'Hallo' })
    })
  })

  await describe('the language of a plain string', async () => {
    await it('is the default one until another is recorded', async () => {
      expect(textLanguages(undefined).plain).toBe('en')
      expect(EN.plain).toBe('en')
      expect(textLanguages({ languages: { default: 'de', others: [] } }).plain).toBe('de')
      expect(SWAPPED.plain).toBe('en')
    })

    await it('decides what the string says in a language', async () => {
      expect(ownText('Hi', 'en', SWAPPED)).toBe('Hi')
      expect(ownText('Hi', 'de', SWAPPED)).toBe(undefined)
      expect(ownText({ de: 'Hallo' }, 'constructor', SWAPPED)).toBe(undefined)
      expect(localesOfText('Hi', SWAPPED)).toStrictEqual(['en'])
      expect(localesOfText('', SWAPPED)).toStrictEqual([])
    })
  })

  await describe('isLocalizedText / languagesError', async () => {
    await it('accepts strings and records of strings only', async () => {
      expect(isLocalizedText('a')).toBe(true)
      expect(isLocalizedText({ en: 'a' })).toBe(true)
      expect(isLocalizedText({ en: 1 })).toBe(false)
      expect(isLocalizedText(['a'])).toBe(false)
      expect(isLocalizedText(null)).toBe(false)
    })

    await it('rejects malformed language blocks', async () => {
      expect(languagesError({ default: 'en', others: ['de', 'pt-BR'] })).toBe(null)
      expect(languagesError({ default: 'English', others: [] })).not.toBe(null)
      expect(languagesError({ default: 'en', others: ['de', 'de'] })).not.toBe(null)
      expect(languagesError({ default: 'en', others: ['en'] })).not.toBe(null)
      expect(languagesError({ default: 'en', others: ['../x'] })).not.toBe(null)
      expect(languagesError({ default: 'en' })).not.toBe(null)
      expect(languagesError(null)).not.toBe(null)
    })
  })
}
