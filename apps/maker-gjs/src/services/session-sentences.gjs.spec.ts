import { describe, expect, it } from '@gjsify/unit'

import { endSentence } from './session-sentences.ts'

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

    await it('takes a name as it is', async () => {
      expect(endSentence({ role: 'joiner', by: 'peer', peerName: '$& %s' })).toContain('$& %s stopped sharing.')
    })
  })
}
