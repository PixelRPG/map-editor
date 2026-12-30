import { describe, expect, it } from '@gjsify/unit'

import {
  askedWords,
  endWords,
  guestSpeech,
  nameWords,
  nobodyWords,
  searchingWords,
  waitingWords,
} from './guest-words.ts'

export default async () => {
  await describe('the words of the page for a guest', async () => {
    await it('are in the first language of the browser that is one of ours', async () => {
      expect(guestSpeech(['de-AT', 'en']).language).toBe('de')
      expect(guestSpeech(['fr', 'en-GB', 'de']).language).toBe('en')
      expect(guestSpeech(['fr']).language).toBe('en')
      expect(guestSpeech([]).language).toBe('en')
    })

    await it('say whom somebody waits for, where that is known', async () => {
      const [en, de] = [guestSpeech(['en']), guestSpeech(['de'])]
      const at = (who: string | null, isBroken = false) => ({ at: 'waiting', who, isBroken }) as const
      expect(waitingWords(de, at('Mia'))).toStrictEqual(['Mia baut gerade weiter.', 'Gleich geht es wieder los.'])
      expect(waitingWords(de, at('$& %s'))[0]).toBe('$& %s baut gerade weiter.')
      expect(waitingWords(en, at('Mia', true))[1]).toBe(
        'When Mia has changed something and plays again, it is tried once more.',
      )
      for (const speech of [en, de])
        for (const isBroken of [true, false])
          expect(waitingWords(speech, at(null, isBroken)).join()).not.toContain('%s')
      const over = { at: 'over', why: 'is-building' } as const
      expect(endWords(de, { ...over, who: 'Mia' })).toStrictEqual(['Mia baut gerade.', 'Versuch es gleich noch mal.'])
      expect(endWords(de, over)[0]).toBe('Dort wird gerade gebaut.')
    })

    await it('say with whom one plays and what, and nothing of it where nobody says', async () => {
      const [en, de] = [guestSpeech(['en']), guestSpeech(['de'])]
      const sign = { who: 'Mia', game: 'Harvest' }
      expect(nameWords(de, { at: 'name', sign })).toStrictEqual(['Spielst du mit Mia?', '„Harvest“'])
      expect(nameWords(en, { at: 'name', sign })).toStrictEqual(['Will you play with Mia?', '“Harvest”'])
      expect(nameWords(de, { at: 'name', sign: null })).toStrictEqual(['Spielst du mit?'])
      expect(askedWords(de, { at: 'asked', who: 'Mia' })).toStrictEqual(['Mia muss noch Ja sagen.'])
      expect(askedWords(de, { at: 'asked', who: null })).toStrictEqual(['Dort muss noch jemand Ja sagen.'])
    })

    await it('say whom we look for, and what may be wrong when that takes long or nobody is there', async () => {
      const [en, de] = [guestSpeech(['en']), guestSpeech(['de'])]
      const at = (who: string | null, isLong = false) => ({ at: 'searching', who, hasPicture: true, isLong }) as const
      expect(searchingWords(de, at('Mia'))).toStrictEqual(['Einen Moment, wir suchen Mia\u00a0…', undefined])
      expect(searchingWords(de, at(null, true))).toStrictEqual([
        'Einen Moment, wir suchen die anderen\u00a0…',
        'Dein Platz wartet auf dich. Ist das andere Gerät noch an?',
      ])
      for (const speech of [en, de]) {
        const [first, lost] = [false, true].map((wasLost) => nobodyWords(speech, { at: 'nobody', wasLost }))
        expect(first[0]).toBe(lost[0])
        expect(first[1]).not.toBe(lost[1])
      }
    })

    await it('say every end in both', async () => {
      const [en, de] = [guestSpeech(['en']), guestSpeech(['de'])]
      expect(Object.keys(de.ends).sort()).toStrictEqual(Object.keys(en.ends).sort())
      const same = Object.keys(en.ends).filter((end) => en.ends[end as 'left'][0] === de.ends[end as 'left'][0])
      expect(same).toStrictEqual([])
    })
  })
}
