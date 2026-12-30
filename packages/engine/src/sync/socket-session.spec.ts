import { describe, expect, it } from '@gjsify/unit'

import { until } from '../until.test-data.ts'
import { SocketSession, type SocketSessionOptions } from './socket-session.ts'
import type { PeerSessionEventMap } from './types.ts'
import { wirePair } from './wire-pair.fixture.ts'

const LIMITS = { messageLength: 1000, messagesPerSecond: 100, charactersPerSecond: 100_000 }

async function connected(over: Partial<SocketSessionOptions> = {}) {
  const wires = wirePair()
  const options = { inbound: LIMITS, maxBacklogBytes: 1_000_000, pulseMs: 10, ...over }
  const host = new SocketSession({ role: 'host', wire: wires.host, ...options })
  const guest = new SocketSession({ role: 'joiner', wire: wires.guest, ...options })
  const closed: string[] = []
  const links: boolean[] = []
  const heard: unknown[] = []
  const watch = (session: SocketSession, name: string) =>
    session.events.on('closed', ({ reason }: PeerSessionEventMap['closed']) => closed.push(`${name}: ${reason}`))
  watch(host, 'host')
  watch(guest, 'guest')
  host.events.on('link-changed', ({ reconnecting }) => links.push(reconnecting))
  host.events.on('op-received', ({ op }) => heard.push(op))
  host.events.on('awareness-received', ({ data }) => heard.push(data))
  await guest.connect()
  await host.connect()
  await until(() => guest.getState() === 'connected')
  const end = () => {
    host.close('ended')
    guest.close('ended')
  }
  return { ...wires, wireOfGuest: wires.guest, wireOfHost: wires.host, host, guest, closed, links, heard, end }
}

export default async () => {
  await describe('a line over one socket', async () => {
    await it('is there for the guest only once the host has spoken', async () => {
      const wires = wirePair()
      const guest = new SocketSession({ role: 'joiner', wire: wires.guest, inbound: LIMITS, maxBacklogBytes: 1000 })
      await guest.connect()
      expect(guest.getState()).toBe('negotiating')
      wires.guest.cut(4004)
      expect(guest.getState()).toBe('closed')
      expect(String(guest.failure?.message)).toContain('4004')
    })

    await it('says that somebody fell silent, takes it back, and ends when it lasts', async () => {
      const { host, links, closed, fallSilent, toHost, toGuest, end } = await connected({ goneMs: 60 })
      fallSilent()
      await until(() => links.length === 1)
      expect([host.isReconnecting(), closed.length]).toStrictEqual([true, 0])
      Object.assign(toHost, { isDead: false })
      Object.assign(toGuest, { isDead: false })
      await until(() => links.length === 2)
      expect(host.isReconnecting()).toBe(false)
      fallSilent()
      await until(() => closed.includes('host: peer-gone'))
      expect(links).toStrictEqual([true, false, true])
      end()
    })

    await it('knows what is still under way, and hears of it before long', async () => {
      const { host, guest, end } = await connected({ pulseMs: 100_000 })
      guest.sendAwareness('x'.repeat(98))
      expect(guest.fastBacklog).toBe(100)
      for (let i = 0; i < 50; i++) guest.sendOp('x'.repeat(98))
      // Each side says it after 4096 characters, without waiting for a beat.
      await until(() => guest.fastBacklog <= 1100)
      expect(host.fastBacklog).toBe(0)
      end()
    })

    await it('believes nobody who says they took more than there was, or takes it back', async () => {
      const { guest, wireOfHost, end } = await connected({ pulseMs: 100_000 })
      guest.sendOp('x'.repeat(98))
      for (const word of ['t101', 't-5', 't1.5', 'tx', 't', 't1e2x']) wireOfHost.send(word)
      await new Promise((done) => setTimeout(done, 5))
      expect(guest.fastBacklog).toBe(100)
      wireOfHost.send('t60')
      wireOfHost.send('t20')
      await until(() => guest.fastBacklog !== 100)
      expect(guest.fastBacklog).toBe(40)
      end()
    })

    await it('lets go of somebody who takes nothing in', async () => {
      const { guest, closed, toHost, end } = await connected({ maxBacklogBytes: 200 })
      // They still talk, so silence is not it.
      toHost.isDead = true
      for (let i = 0; i < 4; i++) guest.sendOp('x'.repeat(98))
      await until(() => closed.includes('guest: too-slow'))
      end()
    })

    await it('passes over what is no word of it', async () => {
      const { host, guest, heard, wireOfGuest, closed, end } = await connected()
      const said: string[] = []
      host.events.on('error', ({ error }) => said.push(error.message))
      for (const junk of ['', 'z', 's', 's{', 'f}', 'w', 'x"y"']) wireOfGuest.send(junk)
      guest.sendOp('fine')
      await until(() => heard.length > 0)
      expect([heard, closed]).toStrictEqual([['fine'], []])
      // Three of them began as a message.
      expect(said.filter((one) => one.includes('no JSON')).length).toBe(3)
      end()
    })

    await it('ends when more comes than was agreed, but only drops what is fast', async () => {
      const { guest, heard, closed, end } = await connected()
      guest.sendAwareness('x'.repeat(2000))
      guest.sendOp('here')
      await until(() => heard.length === 1)
      expect([heard, closed]).toStrictEqual([['here'], []])
      guest.sendOp('x'.repeat(2000))
      await until(() => closed.length === 2)
      expect(closed).toStrictEqual(['host: too-much', 'guest: too-much'])
      end()
    })

    await it('repeats no more than a word of a long reason', async () => {
      const { wireOfGuest, closed } = await connected()
      wireOfGuest.send(`b${'x'.repeat(500)}`)
      await until(() => closed.includes(`host: ${'x'.repeat(64)}`))
    })

    await it('says why it is over, behind everything that was said', async () => {
      const { guest, heard, closed } = await connected()
      guest.sendOp('last')
      guest.close('ended')
      guest.sendOp('too late')
      await until(() => closed.length === 2)
      expect([heard, closed]).toStrictEqual([['last'], ['guest: ended', 'host: ended']])
    })
  })
}
