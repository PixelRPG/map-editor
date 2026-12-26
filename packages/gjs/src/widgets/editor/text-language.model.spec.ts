import { describe, expect, it } from '@gjsify/unit'
import { textLanguages } from '@pixelrpg/engine'
import { speakerWritten, textShown, textWritten, TextLanguageState } from './text-language.model.ts'

const EN = textLanguages({ languages: { default: 'en', others: ['de'] } })
/** The game's words are English, and German became the default later. */
const SWAPPED = textLanguages({ languages: { default: 'de', others: ['en'] }, plainTextLanguage: 'en' })

export default async () => {
  await describe('text language model', async () => {
    await it('shows the default wording in the default language', async () => {
      expect(textShown({ en: 'hi', de: 'hallo' }, 'en', EN)).toStrictEqual({ value: 'hi', hint: '' })
      expect(textShown('hi', 'en', EN)).toStrictEqual({ value: 'hi', hint: '' })
    })

    await it('shows only an existing translation, with the default as hint', async () => {
      expect(textShown({ en: 'hi', de: 'hallo' }, 'de', EN)).toStrictEqual({ value: 'hallo', hint: 'hi' })
      expect(textShown('hi', 'de', EN)).toStrictEqual({ value: '', hint: 'hi' })
      expect(textShown({ en: 'hi' }, 'de', EN)).toStrictEqual({ value: '', hint: 'hi' })
    })

    await it('writes a translation without touching the default', async () => {
      expect(textWritten('hi', 'de', EN, 'hallo')).toStrictEqual({ en: 'hi', de: 'hallo' })
      expect(textWritten({ en: 'hi' }, 'de', EN, 'hallo')).toStrictEqual({ en: 'hi', de: 'hallo' })
    })

    await it('removes an emptied translation but keeps an emptied default', async () => {
      expect(textWritten({ en: 'hi', de: 'hallo' }, 'de', EN, '')).toStrictEqual({ en: 'hi' })
      expect(textWritten('hi', 'de', EN, '')).toBe('hi')
      expect(textWritten('hi', 'en', EN, '')).toBe('')
    })

    await it('shows and writes old words in their language after another one became the default', async () => {
      expect(textShown('hi', 'de', SWAPPED)).toStrictEqual({ value: '', hint: 'hi' })
      expect(textShown('hi', 'en', SWAPPED).value).toBe('hi')
      expect(textWritten('hi', 'de', SWAPPED, 'hallo')).toStrictEqual({ en: 'hi', de: 'hallo' })
      expect(textWritten('hi', 'en', SWAPPED, 'hey')).toBe('hey')
      expect(textWritten('hi', 'en', SWAPPED, '')).toBe('')
      expect(textWritten({ en: 'hi', de: 'hallo' }, 'en', SWAPPED, '')).toStrictEqual({ de: 'hallo' })
      expect(textWritten('', 'de', SWAPPED, 'hallo')).toStrictEqual({ de: 'hallo' })
    })

    await it('keeps the name a person has by itself out in every language, once it is taken out in one', async () => {
      const own = { en: 'Mrs Pell', de: 'Frau Pell' }
      const emptied = (locale: string) => speakerWritten(undefined, textWritten(own, locale, EN, ''), own)
      expect([emptied('en'), emptied('de'), speakerWritten(undefined, '', 'Olaf')]).toStrictEqual(['', '', ''])
      const german = textWritten(own, 'de', EN, 'Oma')
      expect(speakerWritten(undefined, german, own)).toStrictEqual({ en: 'Mrs Pell', de: 'Oma' })
      // A name of the author's own is a text like any other.
      expect(speakerWritten(german, { en: 'Mrs Pell' }, own)).toStrictEqual({ en: 'Mrs Pell' })
      // A thing has none, so there is nothing to keep out.
      expect(speakerWritten('Bird', '', undefined)).toBeUndefined()
    })

    await it('cycles through the languages and falls back when one goes', async () => {
      const state = new TextLanguageState()
      expect(state.multi).toBe(false)
      state.setLanguages(textLanguages({ languages: { default: 'en', others: ['de', 'fr'] } }))
      expect(state.multi).toBe(true)
      let refreshed = 0
      state.track(() => refreshed++)
      state.cycle()
      expect(state.locale).toBe('de')
      state.cycle()
      state.cycle()
      expect(state.locale).toBe('en')
      expect(refreshed).toBe(3)
      state.cycle()
      state.setLanguages(textLanguages({ languages: { default: 'en', others: ['fr'] } }))
      expect(state.locale).toBe('en')
    })

    await it('begins in the default language, English or not, and keeps a choice', async () => {
      const state = new TextLanguageState()
      state.setLanguages(textLanguages({ languages: { default: 'de', others: ['en'] } }))
      expect(state.locale).toBe('de')
      state.cycle()
      state.setLanguages(textLanguages({ languages: { default: 'de', others: ['en'] } }))
      expect(state.locale).toBe('en')
    })
  })
}
