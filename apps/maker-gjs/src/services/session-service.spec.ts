import { describe, expect, it } from '@gjsify/unit'

import {
  FakeRTCPeerConnection,
  type GameProjectResource,
  JoinError,
  rtcFactoryFor,
  type SignallingMessage,
  type SignallingTransport,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { LanDiscoveryEvent } from './lan-discovery-parse.ts'
import { advertisementOf } from './session-advertisement.ts'
import {
  generatePeerId,
  type HostingHandle,
  type SessionBackend,
  SessionService,
  type SessionState,
} from './session-service.ts'

class MockTransport implements SignallingTransport {
  public closed = false
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  send(_msg: SignallingMessage): void {
    /* no-op */
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onMessage(_handler: (msg: SignallingMessage) => void): void {
    /* no-op */
  }
  private onHangUp: (code: number) => void = () => {}
  onClose(handler: (code: number) => void): void {
    this.onHangUp = handler
  }
  hangUp(): void {
    this.onHangUp(1000)
  }
  close(): void {
    this.closed = true
  }
}

class MockBackend implements SessionBackend {
  public browsing = false
  public hostingArgs: { roomId: string; gameName: () => string; hostDisplayName: string } | null = null
  public lanConnectArgs: { host: string; port: number } | null = null
  public relayConnectArgs: { roomId: string; role: 'host' | 'joiner' } | null = null
  public browseListener: ((event: LanDiscoveryEvent) => void) | null = null
  public peerCallbacks: Array<(transport: SignallingTransport) => void> = []
  public lanConnectMock: () => Promise<SignallingTransport> = async () => new MockTransport()
  public relayConnectMock: () => Promise<SignallingTransport> = async () => new MockTransport()
  public hostingPort = 8089
  public answerMs = 0
  public visible: boolean | null = null
  public renames = 0

  startBrowsing(onEvent: (event: LanDiscoveryEvent) => void): void {
    this.browsing = true
    this.browseListener = onEvent
  }
  stopBrowsing(): void {
    this.browsing = false
    this.browseListener = null
  }
  async startHosting(opts: {
    roomId: string
    gameName: () => string
    hostDisplayName: string
  }): Promise<HostingHandle> {
    this.hostingArgs = opts
    const handle: HostingHandle = {
      port: this.hostingPort,
      onPeerConnected: (cb) => this.peerCallbacks.push(cb),
      setVisible: (visible) => {
        this.visible = visible
      },
      renamed: () => {
        this.renames++
      },
      close: async () => {
        this.hostingArgs = null
        this.peerCallbacks = []
      },
    }
    return handle
  }
  async connectLan(host: string, port: number): Promise<SignallingTransport> {
    this.lanConnectArgs = { host, port }
    return this.lanConnectMock()
  }
  async connectRelay(roomId: string, role: 'host' | 'joiner'): Promise<SignallingTransport> {
    this.relayConnectArgs = { roomId, role }
    return this.relayConnectMock()
  }
}

/** The open project. Nobody gets far enough to be sent a copy of it here. */
const openProject = () => ({}) as GameProjectResource

export default async () => {
  await describe('SessionService — state machine', async () => {
    await it('starts in idle', async () => {
      const service = new SessionService(openProject, new MockBackend(), 'peer-test')
      expect(service.getState().kind).toBe('idle')
    })

    await it('startBrowsing → browsing; stopBrowsing → idle', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')
      const states: string[] = []
      service.on('state-changed', (s) => states.push(s.kind))

      service.startBrowsing()
      expect(service.getState().kind).toBe('browsing')
      expect(backend.browsing).toBe(true)

      service.stopBrowsing()
      expect(service.getState().kind).toBe('idle')
      expect(backend.browsing).toBe(false)
      expect(states).toStrictEqual(['browsing', 'idle'])
    })

    await it('forwards LAN discovery events as service-discovered / service-gone', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')

      const discovered: string[] = []
      const gone: string[] = []
      service.on('service-discovered', (s) => discovered.push(s.name))
      service.on('service-gone', (n) => gone.push(n))

      service.startBrowsing()
      backend.browseListener?.({
        kind: 'resolved',
        service: { name: "Bob's", host: 'bob.local', address: '10.0.0.1', port: 8089, txt: { room: 'abc' } },
      })
      backend.browseListener?.({ kind: 'gone', serviceName: "Bob's" })

      expect(discovered).toStrictEqual(["Bob's"])
      expect(gone).toStrictEqual(["Bob's"])
    })
  })

  await describe('SessionService — hosting', async () => {
    await it('startHosting publishes via the backend, transitions to hosting', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')

      const roomId = await service.startHosting({
        gameName: () => 'Test Session',
        hostDisplayName: 'Pascal',
      })

      expect(typeof roomId).toBe('string')
      expect(roomId.length).toBe(8)
      const state = service.getState() as Extract<SessionState, { kind: 'hosting' }>
      expect(state.kind).toBe('hosting')
      expect(state.roomId).toBe(roomId)
      expect(state.port).toBe(backend.hostingPort)
      expect(backend.hostingArgs?.gameName()).toBe('Test Session')
    })

    await it('tells the room about a new name, and only while there is a room', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')

      service.gameRenamed()
      await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      service.gameRenamed()
      await service.leaveSession()
      service.gameRenamed()

      expect(backend.renames).toBe(1)
    })

    await it('rejects starting a second hosting flow while one is active', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')

      await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      let threw = false
      try {
        await service.startHosting({ gameName: () => 'B', hostDisplayName: 'B' })
      } catch {
        threw = true
      }
      expect(threw).toBe(true)
    })

    await it('leaving tears down the publisher + WS server; returns to idle', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')

      await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      await service.leaveSession()

      expect(service.getState().kind).toBe('idle')
      expect(backend.hostingArgs).toBeNull()
    })

    await it('leaving returns to browsing when browsing was on', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')

      service.startBrowsing()
      await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      await service.leaveSession()
      expect(service.getState().kind).toBe('browsing')
    })

    await it('says so when somebody comes and the connection does not get up', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50)
      await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      let failed = 0
      service.on('guest-failed', () => failed++)

      for (const cb of backend.peerCallbacks) cb(new MockTransport())
      await until(() => failed > 0)

      expect(failed).toBe(1)
      // The room stays open: the next one may have more luck.
      expect(service.getState().kind).toBe('hosting')
      await service.leaveSession()
    })

    await it('says nothing of a guest who gave up first', async () => {
      const backend = new MockBackend()
      // Without a real connection: where there is no WebRTC it would fail before anybody can hang up.
      const connect = rtcFactoryFor(new FakeRTCPeerConnection())
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50, connect)
      await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      let failed = 0
      service.on('guest-failed', () => failed++)
      const line = new MockTransport()
      for (const cb of backend.peerCallbacks) cb(line)
      line.hangUp()
      // Longer than the limits above, so a failure would have been told.
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(failed).toBe(0)
      await service.leaveSession()
    })

    await it('turns a guest away when no project is open', async () => {
      const backend = new MockBackend()
      const service = new SessionService(() => null, backend, 'peer-test')
      await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      const transport = new MockTransport()
      for (const cb of backend.peerCallbacks) cb(transport)
      expect(transport.closed).toBe(true)
      await service.leaveSession()
    })
  })

  await describe('SessionService — joining (transport selection)', async () => {
    // joinLan / joinByRoomId eventually construct a CollabSession which
    // creates a real WebRTC peer connection. On Node the constructor
    // throws (no RTCPeerConnection); on GJS @gjsify/webrtc is wired
    // and the negotiation starts for real. We only verify the
    // backend transport-selection step here — the lower layers are
    // exercised by PeerSession's own spec.
    await it('joinLan calls backend.connectLan with the service address + port', async () => {
      const backend = new MockBackend()
      // Short snapshot timeout so the joiner flow rejects quickly
      // without blocking the test runner (the mock peer never
      // responds to the snapshot request).
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50)

      try {
        await service.joinLan({
          name: "Bob's",
          host: 'bob.local',
          address: '10.0.0.1',
          port: 8089,
          txt: { room: 'r1' },
        })
      } catch {
        /* Node: throws on PeerSession constructor (no RTCPeerConnection).
         * GJS: throws on snapshot-request timeout. Either way the
         * backend assertion below still holds because connectLan
         * was called before the throw. */
      }

      expect(backend.lanConnectArgs?.host).toBe('10.0.0.1')
      expect(backend.lanConnectArgs?.port).toBe(8089)
      expect(service.joinedPort).toBe(8089)
    })

    await it('joinByRoomId calls backend.connectRelay with the room id', async () => {
      const backend = new MockBackend()
      // Short snapshot timeout — see joinLan test above for context.
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50)

      try {
        await service.joinByRoomId('a3f2bb91')
      } catch {
        /* Same throw conditions as the LAN sibling above. */
      }

      expect(backend.relayConnectArgs?.roomId).toBe('a3f2bb91')
      expect(backend.relayConnectArgs?.role).toBe('joiner')
    })

    await it('joinByRoomId shortcuts through LAN when the room is discovered locally', async () => {
      // Regression for the hand-test bug user reported on 2026-05-30:
      // pasting `pixelrpg://join/<roomid>` for a same-LAN host hit
      // `Gio.ResolverError: signalling.pixelrpg.example` — the relay
      // URL is a placeholder. Same-LAN joins should never touch the
      // relay; they have a working LAN path right there.
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50)

      // Start browsing + deliver a fake LAN service that advertises
      // room id "abc". The service's connect target is irrelevant —
      // we just want SessionService to file it under the room id.
      service.startBrowsing()
      backend.browseListener?.({
        kind: 'resolved',
        service: {
          name: "Bob's",
          host: 'bob.local',
          address: '127.0.0.1',
          port: 9999,
          txt: { room: 'abc', project: 'Demo' },
        },
      })

      try {
        await service.joinByRoomId('abc')
      } catch {
        /* Snapshot times out after the 50ms ceiling; backend args
         * are recorded before the throw. */
      }

      // LAN path was taken — connectLan called with the discovered
      // service's address/port, connectRelay NOT called.
      expect(backend.lanConnectArgs?.host).toBe('127.0.0.1')
      expect(backend.lanConnectArgs?.port).toBe(9999)
      expect(backend.relayConnectArgs).toBeNull()
    })

    for (const code of ['UKIU8FI3', 'Ukiu8fi3']) {
      await it(`finds the room when the code is written ${code}`, async () => {
        const backend = new MockBackend()
        const service = new SessionService(openProject, backend, 'peer-test', 50, 50)
        service.startBrowsing()
        backend.browseListener?.({
          kind: 'resolved',
          service: { name: "Bob's", host: 'bob.local', address: '127.0.0.1', port: 9999, txt: { room: 'ukiu8fi3' } },
        })
        await service.joinByRoomId(code).catch(() => {})
        expect(backend.lanConnectArgs?.port).toBe(9999)
      })
    }

    await it('joinByRoomId falls back to relay when the room is NOT in the LAN discovery cache', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50)

      // Start browsing but DON'T deliver any service with the room
      // we're about to join.
      service.startBrowsing()
      backend.browseListener?.({
        kind: 'resolved',
        service: {
          name: "Bob's",
          host: 'bob.local',
          address: '127.0.0.1',
          port: 9999,
          txt: { room: 'OTHER_ROOM' },
        },
      })

      try {
        await service.joinByRoomId('abc')
      } catch {
        /* relay attempt fails synthetically via mock */
      }

      expect(backend.relayConnectArgs?.roomId).toBe('abc')
      expect(backend.lanConnectArgs).toBeNull()
    })

    await it('joinByRoomId falls back to relay when the LAN service has gone away', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50)

      service.startBrowsing()
      backend.browseListener?.({
        kind: 'resolved',
        service: {
          name: "Bob's",
          host: 'bob.local',
          address: '127.0.0.1',
          port: 9999,
          txt: { room: 'abc' },
        },
      })
      // Bob's session withdraws — the LAN cache entry must clear so
      // the next join falls through to the relay path.
      backend.browseListener?.({ kind: 'gone', serviceName: "Bob's" })

      try {
        await service.joinByRoomId('abc')
      } catch {
        /* relay attempt fails synthetically via mock */
      }

      expect(backend.relayConnectArgs?.roomId).toBe('abc')
      expect(backend.lanConnectArgs).toBeNull()
    })
  })

  await describe('SessionService — on a device that cannot open a line', async () => {
    await it('neither shares nor knocks, and says why at once', async () => {
      const backend: SessionBackend & MockBackend = new MockBackend()
      backend.checkSupport = () => {
        throw new JoinError('unsupported')
      }
      const service = new SessionService(() => null, backend, 'peer-1')
      const problemOf = (what: Promise<unknown>) =>
        what.then(
          () => null,
          (error: unknown) => (error instanceof JoinError ? error.problem : error),
        )
      const sharing = service.startHosting({ gameName: () => 'P', hostDisplayName: 'Mia' })
      expect(await problemOf(sharing)).toBe('unsupported')
      expect(await problemOf(service.joinByRoomId('k7m2p9qr'))).toBe('unsupported')
      expect(backend.hostingArgs).toBeNull()
      expect(backend.relayConnectArgs).toBeNull()
      expect(backend.browsing).toBe(false)
      expect(service.getState().kind).toBe('idle')
    })
  })

  await describe('SessionService — a game that is not shared any more', async () => {
    const service = { name: 'Demo', host: '', address: '10.0.0.7', port: 9999, txt: { room: 'abc' } }

    await it('leaves the list when joining it finds nobody', async () => {
      const backend = new MockBackend()
      backend.lanConnectMock = async () => {
        throw new Error('refused')
      }
      const sessions = new SessionService(openProject, backend, 'peer-test', 50, 50)
      const gone: string[] = []
      sessions.on('service-gone', (name) => gone.push(name))
      sessions.startBrowsing()
      backend.browseListener?.({ kind: 'resolved', service })
      await sessions.joinLan(service).catch(() => {})
      expect(gone).toStrictEqual(['Demo'])
      // Its code does not lead there either.
      backend.lanConnectArgs = null
      await sessions.joinByRoomId('abc').catch(() => {})
      expect(backend.lanConnectArgs).toBe(null)
    })

    await it('is not in the list when the list comes back: nobody listened meanwhile', async () => {
      const backend = new MockBackend()
      const sessions = new SessionService(openProject, backend, 'peer-test')
      const listed = new Set<string>()
      sessions.on('service-discovered', ({ name }) => listed.add(name))
      sessions.on('service-gone', (name) => listed.delete(name))
      sessions.startBrowsing()
      backend.browseListener?.({ kind: 'resolved', service })
      expect([...listed]).toStrictEqual(['Demo'])
      sessions.stopBrowsing()
      sessions.startBrowsing()
      expect([...listed]).toStrictEqual([])
    })
  })

  await describe('SessionService — a game that is not in the list', async () => {
    const HIDDEN = advertisementOf({ roomId: 'ukiu8fi3', gameName: () => 'Demo', hostDisplayName: 'Mia' }, 9999, false)
    const hidden: LanDiscoveryEvent = {
      kind: 'resolved',
      service: { name: HIDDEN.name, port: 9999, host: 'a.local', address: '10.0.0.7', txt: { ...HIDDEN.txt } },
    }

    await it('is joined with its code, and stays out of the list', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50)
      let listed = 0
      service.on('service-discovered', () => listed++)
      service.startBrowsing()
      backend.browseListener?.(hidden)
      await service.joinByRoomId('ukiu8fi3').catch(() => {})
      expect(backend.lanConnectArgs).toStrictEqual({ host: '10.0.0.7', port: 9999 })
      expect(listed).toBe(0)
    })

    await it('is asked for when nobody has browsed yet, and the browser closes again', async () => {
      const backend = new MockBackend()
      backend.answerMs = 1_000
      const service = new SessionService(openProject, backend, 'peer-test', 50, 50)
      const joining = service.joinByRoomId('ukiu8fi3').catch(() => {})
      expect(service.getState().kind).toBe('connecting')
      expect(backend.browsing).toBe(true)
      backend.browseListener?.(hidden)
      await joining
      expect(backend.lanConnectArgs?.port).toBe(9999)
      expect(backend.browsing).toBe(false)
    })

    await it('is not waited for when there is no daemon that could find it', async () => {
      const looks: LanDiscoveryEvent = { kind: 'looking', possible: false }
      for (const when of ['before', 'meanwhile'] as const) {
        const backend = new MockBackend()
        backend.answerMs = 10_000
        const service = new SessionService(openProject, backend, 'peer-test', 50, 50)
        service.startBrowsing()
        if (when === 'before') backend.browseListener?.(looks)
        const since = Date.now()
        const joining = service.joinByRoomId('ukiu8fi3').catch(() => {})
        if (when === 'meanwhile') backend.browseListener?.(looks)
        await joining
        expect(Date.now() - since < 2_000).toBe(true)
        expect(backend.relayConnectArgs?.roomId).toBe('ukiu8fi3')
      }
    })

    await it('is shown and hidden while it is shared', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')
      service.setVisibleNearby(true)
      expect(backend.visible).toBe(null)
      await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      service.setVisibleNearby(false)
      expect(backend.visible).toBe(false)
      expect(service.getState().kind).toBe('hosting')
      await service.leaveSession()
    })

    await it('does not offer a host their own game, but the others', async () => {
      const backend = new MockBackend()
      const service = new SessionService(openProject, backend, 'peer-test')
      const room = await service.startHosting({ gameName: () => 'A', hostDisplayName: 'A' })
      const listed: string[] = []
      service.on('service-discovered', ({ name }) => listed.push(name))
      service.startBrowsing()
      for (const [name, code] of [
        ['mine', room],
        ['theirs', 'abc'],
      ]) {
        backend.browseListener?.({
          kind: 'resolved',
          service: { name, host: '', address: '', port: 1, txt: { room: code } },
        })
      }
      expect(listed).toStrictEqual(['theirs'])
      expect(service.getState().kind).toBe('hosting')
      await service.leaveSession()
    })
  })

  await describe('generatePeerId', async () => {
    await it('generates `peer-` prefixed ids of the documented length', async () => {
      const id = generatePeerId()
      expect(id).toMatch(/^peer-[a-z0-9]{12}$/)
    })

    await it('returns distinct ids on consecutive calls', async () => {
      const ids = new Set<string>()
      for (let i = 0; i < 20; i++) ids.add(generatePeerId())
      expect(ids.size).toBe(20)
    })
  })
}
