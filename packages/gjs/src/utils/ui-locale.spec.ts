import { describe, expect, it } from '@gjsify/unit'

import { uiLanguage, uiLocale } from './ui-locale.ts'

export default async () => {
  await describe('the language of the window', async () => {
    await it('is written the way Intl reads it', async () => {
      const names = ['de_AT.UTF-8', 'de', 'sr_RS@latin', 'en_GB']
      expect(names.map((name) => uiLocale([name]))).toStrictEqual(['de-AT', 'de', 'sr-RS', 'en-GB'])
      expect(names.map((name) => uiLanguage([name]))).toStrictEqual(['de', 'de', 'sr', 'en'])
    })

    await it('is English where the system names none that Intl knows', async () => {
      for (const names of [['C'], ['C.UTF-8', 'C'], ['POSIX'], [''], [], ['not a language']]) {
        expect([uiLocale(names), uiLanguage(names)]).toStrictEqual(['en', 'en'])
        expect(new Date(2026, 9, 3).toLocaleDateString(uiLocale(names), { month: 'long' })).toBe('October')
      }
    })
  })
}
