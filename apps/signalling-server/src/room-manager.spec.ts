import { describe, expect, it } from '@gjsify/unit'

import { Room } from './room.ts'
import { FakePeer } from './room.test-data.ts'
import { type RoomEvent, RoomManager, type RoomManagerOptions } from './room-manager.ts'

function manager(opts: RoomManagerOptions = {}) {
  const events: RoomEvent[] = []
  const rooms = new RoomManager({ log: (event) => events.push(event), ...opts })
  const open = (code: string, host = new FakePeer()): Room => {
    const room = rooms.open(code, host)
    if (!(room instanceof Room)) throw new Error(room)
    return room
  }
  return { rooms, open, events }
}

export default async () => {
  await describe('RoomManager', async () => {
    await it('opens a room for a host, and finds it for a guest', async () => {
      const { rooms, open } = manager()
      const room = open('a')
      expect(rooms.find('a') === room).toBe(true)
      expect(rooms.find('b')).toBe('no-room')
      expect(rooms.size).toBe(1)
    })

    await it('leaves a code with the host who has it', async () => {
      const { rooms, open, events } = manager()
      open('a')
      expect(rooms.open('a', new FakePeer())).toBe('slot-taken')
      expect(events.at(-1)).toStrictEqual({ kind: 'rejected', roomId: 'a', role: 'host', reason: 'slot-taken' })
    })

    await it('has so many rooms and so many seats in each', async () => {
      const { rooms, open } = manager({ maxRooms: 1 })
      const room = open('a')
      expect(rooms.open('b', new FakePeer())).toBe('too-many-rooms')
      for (let i = 0; i < 8; i++) room.enter(new FakePeer())
      expect(rooms.find('a')).toBe('full')
    })

    await it('ends a room with its host, and leaves the next one under that code alone', async () => {
      const { rooms, open } = manager()
      const before = open('a')
      const guest = new FakePeer()
      before.enter(guest)
      rooms.end(before)
      expect([guest.closedWith, rooms.size]).toStrictEqual([[4010], 0])
      const again = open('a')
      rooms.end(before)
      expect(rooms.find('a') === again).toBe(true)
    })

    await it('clears away a room in which nothing happens', async () => {
      const clock = { now: 0 }
      const { rooms, open } = manager({ idleMs: 1000, now: () => clock.now })
      const [host, guest] = [new FakePeer(), new FakePeer()]
      open('a', host).enter(guest)
      clock.now = 999
      rooms.sweep()
      expect([rooms.size, host.closedWith.length]).toStrictEqual([1, 0])
      clock.now = 1000
      rooms.sweep()
      expect([rooms.size, host.closedWith.length, guest.closedWith.length]).toStrictEqual([0, 1, 1])
    })

    await it('keeps a room in which something happens', async () => {
      const clock = { now: 0 }
      const { rooms, open } = manager({ idleMs: 1000, now: () => clock.now })
      const room = open('a')
      const guest = room.enter(new FakePeer())
      clock.now = 800
      room.fromGuest(guest, { type: 'sdp' })
      clock.now = 1500
      rooms.sweep()
      expect(rooms.size).toBe(1)
    })

    await it('says what happened, with the room and who it was', async () => {
      const { rooms, open, events } = manager()
      const room = open('a')
      rooms.find('a')
      room.fromGuest(room.enter(new FakePeer()), { type: 'sdp' })
      rooms.end(room)
      expect(events.map(({ kind }) => kind)).toStrictEqual(['joined', 'joined', 'message', 'left'])
    })
  })
}
