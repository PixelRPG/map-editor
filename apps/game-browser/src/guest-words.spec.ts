import { describe, expect, it } from '@gjsify/unit'

import { guestSpeech } from './guest-words.ts'

export default async () => {
  await describe('the words of the page for a guest', async () => {
    await it('are in the first language of the browser that is one of ours', async () => {
      expect(guestSpeech(['de-AT', 'en']).language).toBe('de')
      expect(guestSpeech(['fr', 'en-GB', 'de']).language).toBe('en')
      expect(guestSpeech(['fr']).language).toBe('en')
      expect(guestSpeech([]).language).toBe('en')
    })

    await it('say every end in both', async () => {
      const [en, de] = [guestSpeech(['en']), guestSpeech(['de'])]
      expect(Object.keys(de.ends).sort()).toStrictEqual(Object.keys(en.ends).sort())
      const same = Object.keys(en.ends).filter((end) => en.ends[end as 'left'][0] === de.ends[end as 'left'][0])
      expect(same).toStrictEqual([])
    })
  })
}
