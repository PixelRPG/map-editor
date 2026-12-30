import { describe, expect, it } from '@gjsify/unit'

import { endWords, guestSpeech, waitingWords } from './guest-words.ts'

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

    await it('say every end in both', async () => {
      const [en, de] = [guestSpeech(['en']), guestSpeech(['de'])]
      expect(Object.keys(de.ends).sort()).toStrictEqual(Object.keys(en.ends).sort())
      const same = Object.keys(en.ends).filter((end) => en.ends[end as 'left'][0] === de.ends[end as 'left'][0])
      expect(same).toStrictEqual([])
    })
  })
}
