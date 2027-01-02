import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent } from '../types/index.ts'
import { TextsMeanwhile, UnreadTexts } from './unread-texts.ts'
import type { Said } from './what-crosses.ts'

const text = (words: string): Said => [EngineEvent.SHOW_TEXT_REQUESTED, { text: words }] as Said
const CLOSED = [EngineEvent.DIALOGUE_CLOSED, {}] as Said
const ASKED = [EngineEvent.ASK_REQUESTED, { prompt: 'Which?', options: [] }] as unknown as Said

/** A box that is read as soon as it says something: what was in it, each time it is somebody's own with a star. */
function reader() {
  const shown: string[] = []
  const texts: UnreadTexts = new UnreadTexts({
    say: ([type, event]) => {
      const { text: words, isOwn } = event as { text?: string; isOwn?: boolean }
      shown.push(type === EngineEvent.DIALOGUE_CLOSED ? 'closed' : `${words ?? 'asked'}${isOwn ? '*' : ''}`)
    },
    isRead: () => false,
    keep: () => void shown.push('kept'),
  })
  const readAll = () => {
    for (let i = 0; i < 99; i++) {
      texts.next(false, () => true)
      texts.closed()
    }
    return shown.splice(0)
  }
  return { texts, readAll }
}

export default async () => {
  await describe('The texts somebody has missed', async () => {
    await it('are none as long as nothing was closed, and no questions', async () => {
      const meanwhile = new TextsMeanwhile([text('One')])
      expect(meanwhile.missed).toBe(null)
      for (const said of [CLOSED, ASKED]) meanwhile.hear(said)
      expect(meanwhile.missed).toStrictEqual([text('One'), CLOSED])
    })

    await it('are the last ones after a very long wait', async () => {
      const [meanwhile, { texts, readAll }] = [new TextsMeanwhile(), reader()]
      for (let i = 1; i <= 50; i++) for (const said of [text(`${i}`), CLOSED]) meanwhile.hear(said)
      for (const said of meanwhile.missed ?? []) texts.hear(said)
      const read = readAll()
      expect([read.length, read[0], read.at(-1)]).toStrictEqual([32, '19*', '50*'])
    })

    await it('go along through a door with the one that is open, and nowhere else', async () => {
      for (const goesOn of [true, false]) {
        const { texts, readAll } = reader()
        for (const said of [text('One'), CLOSED, text('Two'), CLOSED]) texts.hear(said)
        texts.next(false, () => true)
        texts.leave(goesOn)
        expect(readAll()).toStrictEqual(goesOn ? ['One*', 'One*', 'Two*'] : ['One*'])
      }
    })
  })
}
