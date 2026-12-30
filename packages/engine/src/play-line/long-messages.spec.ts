import { describe, expect, it } from '@gjsify/unit'
import type { LineMessage } from '../sync/device-line.ts'
import { LongMessages, LongMessagesIn, type PlayLine } from './long-messages.ts'
import { PART_KIND } from './messages.ts'

/** What is sent, and what the other side makes of it. */
function pair() {
  const sent: LineMessage[] = []
  const back = new LongMessagesIn()
  const out = new LongMessages({ send: (message: LineMessage) => void sent.push(message) } as unknown as PlayLine)
  return { out, sent, got: () => sent.splice(0).flatMap((message) => back.take(message) ?? []) }
}
const message = (kind: string, length: number): LineMessage => ({ kind, payload: { text: 'ä€😀x'.repeat(length / 5) } })

export default async () => {
  await describe('a message of any length', async () => {
    await it('goes as it is where it is short', async () => {
      const { out, sent } = pair()
      expect(out.send(message('a', 1000))).toBe(true)
      expect(sent.map(({ kind }) => kind)).toStrictEqual(['a'])
    })

    await it('arrives whole and in order, whatever it is made of', async () => {
      const { out, sent, got } = pair()
      const all = [message('a', 1000), message('b', 400_000), message('c', 10), message('d', 300_000), message('e', 10)]
      for (const one of all) out.send(one)
      for (let ms = 0; ms <= 5000; ms += 16) out.tick(ms)
      expect(sent.filter(({ kind }) => kind === PART_KIND).length).toBeGreaterThan(20)
      expect(got()).toStrictEqual(all)
    })

    await it('takes its time, so that the line does not take it for somebody who floods it', async () => {
      const { out, sent } = pair()
      out.send(message('b', 4_000_000))
      out.tick(0)
      out.tick(1000)
      expect(sent.length).toBeLessThanOrEqual(64)
    })

    await it('is refused where it is longer than any game, and nothing of it is sent', async () => {
      const { out, sent } = pair()
      expect(out.send(message('b', 9_000_000))).toBe(false)
      out.tick(0)
      expect(sent).toStrictEqual([])
    })

    await it('ignores parts that make no sense', async () => {
      const back = new LongMessagesIn()
      const junk = [null, 7, {}, { transferId: 'a' }, { transferId: 'a', chunkIndex: 0, totalChunks: 1e9, data: '' }]
      for (const payload of junk) expect(back.take({ kind: PART_KIND, payload })).toBe(null)
      expect(back.take({ kind: 'a', payload: 1 })).toStrictEqual({ kind: 'a', payload: 1 })
    })
  })
}
