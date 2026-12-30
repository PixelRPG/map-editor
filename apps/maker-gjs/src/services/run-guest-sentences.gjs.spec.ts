import { describe, expect, it } from '@gjsify/unit'

import type { GuestEnd } from './run-guest.ts'
import { endWords, keptRunWords, stageSentence, waitingWords } from './run-guest-sentences.ts'

const ENDS = Object.keys({
  'they-left': 0,
  lost: 0,
  'sent-away': 0,
  'no-game': 0,
  'not-found': 0,
  'no-answer': 0,
  'not-answered': 0,
  'too-late': 0,
  'is-building': 0,
  'turned-away': 0,
  full: 0,
  'no-relay': 0,
  'other-kind': 0,
  'other-version': 0,
  unsupported: 0,
  'too-many-tries': 0,
  busy: 0,
  failed: 0,
} satisfies Record<GuestEnd, 0>) as GuestEnd[]

export default async () => {
  await describe('what somebody reads who plays along', async () => {
    await it('is whole with a name and without one, whatever is in the name', async () => {
      for (const who of ['Mia', '$& %s', null]) {
        const said = ENDS.map((why) => endWords(why, who)).map(({ title, more = '' }) => title + more)
        for (const at of ['knocking', 'asked', 'searching'] as const) said.push(stageSentence({ at }, who))
        for (const isOver of [true, false]) said.push(...Object.values(keptRunWords({ who, isOver })))
        for (const isBroken of [true, false]) said.push(...Object.values(waitingWords(isBroken, who)))
        for (const words of said) {
          expect(words).not.toContain('null')
          if (who !== '$& %s') expect(words).not.toContain('%')
        }
      }
      expect(stageSentence({ at: 'asked' }, '$& %s')).toBe('$& %s still has to say Yes.')
    })

    await it('says No only after a No', async () => {
      expect(endWords('turned-away', 'Mia').title).toBe('Mia does not want to right now.')
      expect(endWords('not-answered', 'Mia').title).toBe('Mia has not answered yet.')
      expect(endWords('no-answer', 'Mia').title).toBe('Mia’s device does not answer.')
    })

    await it('offers no other try where it is over or would change nothing', async () => {
      const last = ENDS.filter((why) => !endWords(why, 'Mia').canRetry)
      expect(last.sort()).toStrictEqual(['they-left', 'unsupported'])
    })

    await it('says to somebody who was let go that they can knock again', async () => {
      expect(endWords('sent-away', 'Mia').more).toBe('You can knock again if you like.')
    })

    await it('counts whole steps, and never says 100 before all is there', async () => {
      expect(stageSentence({ at: 'coming', share: 0.409 }, 'Mia')).toBe('The game is coming: 40\u00a0%')
      expect(stageSentence({ at: 'coming', share: 0.999 }, 'Mia')).toBe('The game is coming: 99\u00a0%')
    })
  })
}
