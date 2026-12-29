import { describe, expect, it, spy } from '@gjsify/unit'

import { type RoomEvent, RoomManager } from './room-manager.ts'
import type { SignallingPeer } from './types.ts'

class FakePeer implements SignallingPeer {
  public readonly received: string[] = []
  public closed = false
  send(frame: string): void {
    this.received.push(frame)
  }
  close(): void {
    this.closed = true
  }
}

export default async () => {
  await describe('RoomManager', async () => {
    await it('admits one host and one joiner per room', async () => {
      const rm = new RoomManager()
      expect(rm.join('a', 'host', new FakePeer())).toBe(true)
      expect(rm.join('a', 'joiner', new FakePeer())).toBe(true)
      expect(rm.size).toBe(1)
    })

    await it('rejects a second peer trying to claim a taken slot', async () => {
      const events: RoomEvent[] = []
      const rm = new RoomManager({ log: (e) => events.push(e) })
      rm.join('a', 'host', new FakePeer())
      expect(rm.join('a', 'host', new FakePeer())).toBe(false)
      const rejected = events.find((e) => e.kind === 'rejected')
      expect(rejected?.kind).toBe('rejected')
      if (rejected?.kind === 'rejected') {
        expect(rejected.role).toBe('host')
        expect(rejected.reason).toBe('slot-taken')
      }
    })

    await it('opens a room for a host only, and so many of them', async () => {
      const rm = new RoomManager({ maxRooms: 1 })
      expect([rm.refusalOf('a', 'joiner'), rm.join('a', 'joiner', new FakePeer()), rm.size]).toStrictEqual([
        'no-room',
        false,
        0,
      ])
      rm.join('a', 'host', new FakePeer())
      expect(rm.refusalOf('b', 'host')).toBe('too-many-rooms')
      expect(rm.refusalOf('a', 'joiner')).toBe(null)
    })

    await it('ends with one of the two, and leaves the next room under that code alone', async () => {
      const rm = new RoomManager()
      const [host, joiner, again] = [new FakePeer(), new FakePeer(), new FakePeer()]
      rm.join('a', 'host', host)
      rm.join('a', 'joiner', joiner)
      rm.leave('a', 'host', 'disconnect', host)
      expect(joiner.closed).toBe(true)
      expect(rm.refusalOf('a', 'joiner')).toBe('no-room')

      expect(rm.join('a', 'host', again)).toBe(true)
      expect(rm.join('a', 'joiner', new FakePeer())).toBe(true)
      rm.leave('a', 'joiner', 'disconnect', joiner)
      expect([rm.refusalOf('a', 'joiner'), again.closed]).toStrictEqual(['slot-taken', false])
    })

    await it('forwards frames between host and joiner, never echoing to sender', async () => {
      const rm = new RoomManager()
      const host = new FakePeer()
      const joiner = new FakePeer()
      rm.join('a', 'host', host)
      rm.join('a', 'joiner', joiner)

      rm.forward('a', 'host', '{"type":"sdp","payload":1}', 'sdp')
      expect(joiner.received).toStrictEqual(['{"type":"sdp","payload":1}'])
      expect(host.received).toStrictEqual([])

      rm.forward('a', 'joiner', '{"type":"ice-candidate","payload":null}', 'ice-candidate')
      expect(host.received).toStrictEqual(['{"type":"ice-candidate","payload":null}'])
      expect(joiner.received).toHaveLength(1)
    })

    await it('drops frames when the counterpart slot is empty', async () => {
      const rm = new RoomManager()
      const host = new FakePeer()
      rm.join('a', 'host', host)
      // No joiner yet — forward must be a no-op, not throw.
      expect(() => rm.forward('a', 'host', '{"type":"sdp"}', 'sdp')).not.toThrow()
      expect(host.received).toStrictEqual([])
    })

    await it('reaps the room once both slots are empty', async () => {
      const events: RoomEvent[] = []
      const rm = new RoomManager({ log: (e) => events.push(e) })

      rm.join('a', 'host', new FakePeer())
      rm.join('a', 'joiner', new FakePeer())
      rm.leave('a', 'host')
      expect(rm.size).toBe(1) // joiner is still there
      rm.leave('a', 'joiner')
      expect(rm.size).toBe(0)
      const reaped = events.filter((e) => e.kind === 'reaped')
      expect(reaped.length).toBe(1)
    })

    await it('reaps idle rooms via sweep() based on the supplied clock', async () => {
      let t = 0
      const rm = new RoomManager({ idleMs: 1000, now: () => t })
      const host = new FakePeer()
      rm.join('a', 'host', host)

      t = 999
      rm.sweep()
      expect(rm.size).toBe(1) // not idle long enough
      expect(host.closed).toBe(false)

      t = 1500
      rm.sweep()
      expect(rm.size).toBe(0)
      expect(host.closed).toBe(true)
    })

    await it('does not reap a room receiving traffic', async () => {
      let t = 0
      const rm = new RoomManager({ idleMs: 1000, now: () => t })
      const host = new FakePeer()
      const joiner = new FakePeer()
      rm.join('a', 'host', host)
      rm.join('a', 'joiner', joiner)

      t = 800
      rm.forward('a', 'host', '{"type":"sdp"}', 'sdp')

      t = 1500
      rm.sweep()
      expect(rm.size).toBe(1) // lastActivity bumped by the forward at t=800
    })

    await it('reaps a half-occupied room even when the lone peer keeps sending', async () => {
      let t = 0
      const rm = new RoomManager({ idleMs: 1000, now: () => t })
      const host = new FakePeer()
      rm.join('a', 'host', host) // lastActivity = 0, no joiner

      // Host keeps retrying SDP offers with no joiner present. These futile
      // forwards must NOT refresh lastActivity — otherwise the half-occupied
      // room would never hit the idle sweep.
      t = 500
      rm.forward('a', 'host', '{"type":"sdp"}', 'sdp')
      t = 900
      rm.forward('a', 'host', '{"type":"sdp"}', 'sdp')

      t = 1500
      rm.sweep()
      expect(rm.size).toBe(0) // reaped — lastActivity stayed at the join (t=0)
      expect(host.closed).toBe(true)
    })

    await it('logs each high-level event with the room + role context', async () => {
      const log = spy((_event: RoomEvent): void => {})
      const rm = new RoomManager({ log })

      rm.join('a', 'host', new FakePeer())
      rm.join('a', 'joiner', new FakePeer())
      rm.forward('a', 'host', '{"type":"sdp"}', 'sdp')
      rm.leave('a', 'host')
      rm.leave('a', 'joiner')

      const kinds = log.calls.map((c) => (c.arguments[0] as RoomEvent).kind)
      expect(kinds).toStrictEqual(['joined', 'joined', 'message', 'left', 'left', 'reaped'])
    })
  })
}
