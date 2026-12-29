import { describe, expect, it } from '@gjsify/unit'

import { readHostWord, readRelayWord } from './relay-protocol.ts'

export default async () => {
  await describe('the words between the relay and a host', async () => {
    await it('are read as they are meant', async () => {
      const words = [
        { guest: 1, event: 'came' },
        { guest: 2, event: 'gone' },
        { guest: 3, message: { type: 'sdp' } },
      ]
      expect(words.map((word) => readRelayWord(JSON.stringify(word)))).toStrictEqual(words)
      const said = [{ guest: 1, message: { type: 'bye' } }, { guest: 1, close: 4004 }, { type: 'here' }]
      expect(said.map((word) => readHostWord(JSON.stringify(word)))).toStrictEqual(said)
    })

    await it('are nothing when they are anything else', async () => {
      const junk = ['', '{', 'null', '7', '[]', '{}', '{"guest":0,"event":"came"}', '{"guest":1.5,"close":4004}']
      const half = [
        '{"guest":"1","message":{}}',
        '{"guest":1}',
        '{"guest":1,"message":"sdp"}',
        '{"guest":1,"event":"x"}',
      ]
      for (const text of [...junk, ...half]) {
        expect([readRelayWord(text), readHostWord(text)]).toStrictEqual([null, null])
      }
    })
  })
}
