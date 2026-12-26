import { describe, expect, it } from '@gjsify/unit'

import { until } from '../until.test-data.ts'

import {
  createConnectedSessionPair,
  FakeRTCPeerConnection,
  flushMicrotasks,
  InMemoryTransport,
  rtcFactoryFor,
} from './in-memory-transport.ts'
import { PeerPulse } from './peer-pulse.ts'
import { PeerSession } from './peer-session.ts'

import { SignallingClosedError } from './types.ts'

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function pulse() {
  const seen: string[] = []
  const p = new PeerPulse({
    beatMs: 1_000,
    send: () => seen.push('beat'),
    onQuiet: (quiet) => seen.push(quiet ? 'quiet' : 'back'),
    onGone: () => seen.push('gone'),
  })
  // The beats by hand: no spec waits for a clock.
  const beats = (count: number) => {
    for (let i = 0; i < count; i++) (p as unknown as { beat(): void }).beat()
  }
  return { p, beats, news: () => seen.filter((entry) => entry !== 'beat') }
}

export default async () => {
  await describe('PeerPulse', async () => {
    await it('shows a silence and never ends a session for it', async () => {
      const { p, beats, news } = pulse()
      beats(4)
      expect(news()).toStrictEqual([])
      beats(60)
      expect(news()).toStrictEqual(['quiet'])
      p.heard()
      expect(news()).toStrictEqual(['quiet', 'back'])
    })

    await it('knows after three beats that a silent peer whose line was cut is gone', async () => {
      const { p, beats, news } = pulse()
      p.lineCut()
      // Was on its way when the app was closed.
      p.heard()
      beats(2)
      expect(news()).toStrictEqual([])
      beats(1)
      expect(news()).toStrictEqual(['gone'])
    })

    await it('forgets a cut line when the peer goes on talking', async () => {
      const { p, beats, news } = pulse()
      p.lineCut()
      beats(2)
      p.heard()
      beats(4)
      expect(news()).toStrictEqual([])
    })

    await it('says whether anybody is there: at the next word, or not after a silence', async () => {
      const p = new PeerPulse({ beatMs: 5, send() {}, onQuiet() {}, onGone() {} })
      const answer = p.isHeardWithin(400)
      p.heard()
      expect(await answer).toBe(true)
      expect(await p.isHeardWithin(2)).toBe(false)
      for (let i = 0; i < 3; i++) (p as unknown as { beat(): void }).beat()
      const was = p.isHeardWithin(3)
      p.heard()
      expect(await was).toBe(false)
    })
  })

  await describe('PeerSession, when the other app is gone', async () => {
    await it('keeps two quiet people connected, and does not pass the beats on', async () => {
      const pair = await createConnectedSessionPair({ pulseMs: 5 })
      const ops: unknown[] = []
      let closed = 0
      pair.joiner.events.on('op-received', ({ op }) => ops.push(op))
      pair.joiner.events.on('closed', () => closed++)
      pair.hostTransport.cut()
      // 24 beats: without one for so long the other would be taken for gone.
      await wait(120)
      expect(closed).toBe(0)
      expect(ops).toHaveLength(0)
      expect(pair.joiner.isReconnecting()).toBe(false)
      pair.close()
    })

    await it('says so and closes when the line is cut and nothing comes any more', async () => {
      const pair = await createConnectedSessionPair({ pulseMs: 5 })
      const reasons: string[] = []
      pair.joiner.events.on('closed', ({ reason }) => reasons.push(reason))
      pair.hostOpChannel.send = () => {}
      await until(() => pair.joiner.isReconnecting())
      expect(pair.joiner.isReconnecting()).toBe(true)
      expect(reasons).toHaveLength(0)
      pair.hostTransport.cut()
      await until(() => reasons.length > 0)
      expect(reasons).toStrictEqual(['peer-gone'])
      pair.close()
    })

    await it('does not wait for a handshake nobody can finish', async () => {
      const line = new InMemoryTransport()
      const hostLine = new InMemoryTransport()
      hostLine.other = line
      line.other = hostLine
      const joiner = new PeerSession({
        role: 'joiner',
        signalling: line,
        rtcFactory: rtcFactoryFor(new FakeRTCPeerConnection()),
      })
      const errors: Error[] = []
      joiner.events.on('error', ({ error }) => errors.push(error))
      await joiner.connect()
      hostLine.cut(1013)
      await flushMicrotasks()
      expect(joiner.getState()).toBe('closed')
      expect(errors[0] instanceof SignallingClosedError && errors[0].code).toBe(1013)
      expect(joiner.failure === errors[0]).toBe(true)
    })
  })
}
