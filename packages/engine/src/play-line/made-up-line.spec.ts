/** The line the games over a bad line are played on: what it loses, holds up and brings later. */

import { describe, expect, it } from '@gjsify/unit'
import { madeUpLine, type Weather } from './made-up-line.fixture.ts'

const EVERY_MS = 10
const MESSAGES = 60

/** The host says a number every 10 ms. When each came to the guest, over the sure channel and over the fast one. */
function told(weather: Weather, during: (line: ReturnType<typeof madeUpLine>, ms: number) => void = () => {}) {
  let now = 0
  const line = madeUpLine(() => now, weather)
  const sure: { at: number; ms: number }[] = []
  const fast: { at: number; ms: number }[] = []
  line.guest.events.on('message', ({ payload }) => sure.push({ at: payload as number, ms: now }))
  line.guest.events.on('fast-message', ({ payload }) => fast.push({ at: payload as number, ms: now }))
  for (; now < 20_000; now += EVERY_MS) {
    during(line, now)
    const at = now / EVERY_MS
    if (at < MESSAGES) {
      line.host.send({ kind: 'sure', payload: at })
      line.host.sendFast({ kind: 'fast', payload: at })
    }
    line.deliver()
  }
  return { sure, fast }
}
const late = (all: readonly { at: number; ms: number }[]) => all.map(({ at, ms }) => ms - at * EVERY_MS)
const inOrder = Array.from({ length: MESSAGES }, (_, at) => at)

export default async () => {
  await describe('a made-up line', async () => {
    await it('brings everything one way later when nothing is lost', async () => {
      const { sure, fast } = told({ delayMs: 100 })
      expect(sure.map(({ at }) => at)).toStrictEqual(inOrder)
      expect(fast.map(({ at }) => at)).toStrictEqual(inOrder)
      expect([...new Set([...late(sure), ...late(fast)])]).toStrictEqual([100])
    })

    await it('loses only what is fast, as long as nobody asks for more', async () => {
      const { sure, fast } = told({ delayMs: 100, loss: 0.2 })
      expect([...new Set(late(sure))]).toStrictEqual([100])
      expect(fast.length < MESSAGES && fast.length > MESSAGES / 2).toBe(true)
    })

    await it('sends a lost message of the sure channel again, and all behind it wait for it', async () => {
      const { sure } = told({ delayMs: 100, loss: 0.1, losesSure: true })
      // Nothing is missing, and nothing overtakes.
      expect(sure.map(({ at }) => at)).toStrictEqual(inOrder)
      const lost = late(sure).indexOf(300)
      expect(lost >= 0).toBe(true)
      // Said up to 200 ms after it, they would have been there before it was sent again.
      const behind = sure.slice(lost + 1, lost + 20)
      expect(behind.length).toBe(19)
      expect(behind.every(({ ms }) => ms >= sure[lost].ms)).toBe(true)
    })

    await it('keeps what is sure while the network is gone, and nothing of what is fast', async () => {
      const cut = (line: ReturnType<typeof madeUpLine>, ms: number) => {
        if (ms === 200) line.cut(true)
        if (ms === 5000) line.cut(false)
      }
      const { sure, fast } = told({ delayMs: 50 }, cut)
      expect(sure.map(({ at }) => at)).toStrictEqual(inOrder)
      expect(sure.filter(({ ms }) => ms === 5000).map(({ at }) => at)).toStrictEqual(inOrder.slice(15))
      // Said before the network went, and under way.
      expect(Math.max(...fast.map(({ at }) => at))).toBe(19)
    })

    await it('is the same line for the same seed', async () => {
      const weather = { delayMs: 150, jitterMs: 60, loss: 0.1, losesSure: true }
      expect(told({ ...weather, seed: 7 })).toStrictEqual(told({ ...weather, seed: 7 }))
      expect(told({ ...weather, seed: 7 })).not.toStrictEqual(told({ ...weather, seed: 8 }))
    })
  })
}
