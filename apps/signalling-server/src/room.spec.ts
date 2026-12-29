import { describe, expect, it } from '@gjsify/unit'

import { Room } from './room.ts'
import { FakePeer } from './room.test-data.ts'
import type { RoomEvent } from './room-manager.ts'

const OFFER = { type: 'sdp', payload: 1 }

function opened() {
  const host = new FakePeer()
  const events: RoomEvent[] = []
  const clock = { now: 0 }
  const room = new Room('a', host, { now: () => clock.now, log: (event) => events.push(event) })
  const enter = () => {
    const peer = new FakePeer()
    return { peer, guest: room.enter(peer) }
  }
  return { host, events, clock, room, enter }
}

export default async () => {
  await describe('a room at the relay', async () => {
    await it('tells the host who comes, and whose each message is', async () => {
      const { host, room, enter } = opened()
      const [one, two] = [enter(), enter()]
      room.fromGuest(two.guest, OFFER)
      expect(host.received).toStrictEqual([
        { guest: one.guest, event: 'came' },
        { guest: two.guest, event: 'came' },
        { guest: two.guest, message: OFFER },
      ])
      expect(one.peer.received).toHaveLength(0)
    })

    await it('brings a word of the host to the one it is for, and to nobody else', async () => {
      const { room, enter } = opened()
      const [one, two] = [enter(), enter()]
      expect(room.fromHost({ guest: one.guest, message: OFFER })).toBe(true)
      expect([one.peer.received, two.peer.received]).toStrictEqual([[OFFER], []])
      expect(room.fromHost({ guest: 99, message: OFFER })).toBe(true)
    })

    await it('passes on nothing from a host that does not belong to finding each other', async () => {
      const { room, enter } = opened()
      const { peer, guest } = enter()
      expect([
        room.fromHost({ guest, message: { type: 'chat' } }),
        room.fromHost({ guest, message: {} }),
      ]).toStrictEqual([false, false])
      expect(peer.received).toHaveLength(0)
    })

    await it('tells the host who left, and never gives their number to another', async () => {
      const { host, room, enter } = opened()
      const one = enter()
      room.guestLeft(one.guest)
      expect(host.received.at(-1)).toStrictEqual({ guest: one.guest, event: 'gone' })
      expect(enter().guest === one.guest).toBe(false)
    })

    await it('hangs up on the one the host sends away, with a code a guest may hear', async () => {
      const { host, room, enter } = opened()
      const [one, two, three] = [enter(), enter(), enter()]
      room.fromHost({ guest: one.guest, close: 4004 })
      room.fromHost({ guest: two.guest, close: 4029 })
      expect([one.peer.closedWith, two.peer.closedWith, three.peer.closedWith]).toStrictEqual([[4004], [4010], []])
      const heard = host.received.length
      room.guestLeft(one.guest)
      expect(host.received).toHaveLength(heard)
    })

    await it('is full with eight', async () => {
      const { room, enter } = opened()
      const guests = Array.from({ length: 8 }, enter)
      expect(room.isFull).toBe(true)
      room.guestLeft(guests[3].guest)
      expect(room.isFull).toBe(false)
    })

    await it('ends for all when the host goes, and is silent from then on', async () => {
      const { host, room, enter } = opened()
      const [one, two] = [enter(), enter()]
      const heard = host.received.length
      room.end()
      room.guestLeft(one.guest)
      room.fromGuest(two.guest, OFFER)
      expect([one.peer.closedWith, two.peer.closedWith]).toStrictEqual([[4010], [4010]])
      expect(host.received).toHaveLength(heard)
    })

    await it('stays in use while the host says so for its guests, and not for itself alone', async () => {
      const { clock, room, enter } = opened()
      clock.now = 500
      room.fromHost({ type: 'here' })
      expect(room.isIdleSince(0)).toBe(true)
      enter()
      clock.now = 900
      room.fromHost({ type: 'here' })
      expect([room.isIdleSince(899), room.isIdleSince(900)]).toStrictEqual([false, true])
    })
  })
}
