import { describe, expect, it } from '@gjsify/unit'

import { doorShutSentence, endSentence, joinedSentence, leftSentence, ownVersionName } from './session-sentences.ts'

export default async () => {
  await describe('what is said when a session is over', async () => {
    await it('tells a host whose guest is gone that the sharing goes on', async () => {
      expect(endSentence({ role: 'host', by: 'peer', peerName: 'Tom', goesOn: true })).toBe(
        'Tom left. You are still sharing, with the same code.',
      )
      expect(endSentence({ role: 'host', by: 'lost', peerName: null, goesOn: true })).toBe(
        'The connection to Somebody broke. You are still sharing, with the same code.',
      )
      expect(endSentence({ role: 'host', by: 'me', peerName: 'Tom' })).toBe('You are not sharing any more.')
    })

    await it('tells a guest that a copy stays, and where', async () => {
      for (const by of ['me', 'peer'] as const) {
        expect(endSentence({ role: 'joiner', by, peerName: 'Mia' })).toContain(
          'A copy of the game stays with you, on the start page.',
        )
      }
    })

    await it('is short where a button stands beside it: on a phone it lies over the map', async () => {
      const said = (['lost', 'slow'] as const).map((by) => endSentence({ role: 'joiner', by, peerName: 'Mia' }))
      expect(said).toStrictEqual([
        'The connection to Mia broke. You keep a copy.',
        'The connection to Mia was too slow. You keep a copy.',
      ])
    })

    await it('says who is gone where others go on, and why', async () => {
      expect(leftSentence({ by: 'peer', peerName: 'Tom' })).toBe('Tom left.')
      expect(leftSentence({ by: 'lost', peerName: 'Tom' })).toBe(
        'The connection to Tom broke. The same code lets them in again.',
      )
      expect(leftSentence({ by: 'slow', peerName: null })).toBe(
        'Somebody could not keep up and is out. The same code lets them in again.',
      )
    })

    await it('takes a name as it is', async () => {
      expect(endSentence({ role: 'joiner', by: 'peer', peerName: '$& %s' })).toContain('$& %s stopped sharing.')
    })
  })

  await describe('what is said where a door stays shut', async () => {
    await it('says what to do about it', async () => {
      expect(doorShutSentence('nameless')).toBe('First you need a name. Go back and try again.')
      expect(doorShutSentence('other')).toBe('That did not work. Go back and try again.')
      expect(doorShutSentence('unsupported')).toContain('cannot connect')
      expect(doorShutSentence('unsupported')).toContain('GStreamer')
    })
  })

  await describe('what is said to a guest who is in', async () => {
    await it('names the version they had made alone', async () => {
      expect(ownVersionName('$& %s', 1)).toBe('$& %s (your version)')
      expect(joinedSentence(ownVersionName('Meadow', 2))).toBe(
        'You are in! Your own version stays: “Meadow (your version 2)”. You find it on the start page.',
      )
      expect(joinedSentence(null)).toBe('You are in! Open a map and build together.')
    })
  })
}
