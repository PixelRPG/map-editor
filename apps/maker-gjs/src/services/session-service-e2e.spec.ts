/**
 * End-to-end test that mimics the actual two-instance Pair-Editing
 * hand-test in process: one host SessionService starts hosting,
 * another joiner SessionService joins via real LAN signalling
 * (WebSocketServer + WebSocket on loopback), the host streams its
 * snapshot, the joiner writes it to sandbox, both reach
 * `connected`.
 *
 * What's real here:
 *   - Both SessionService instances (the same class the maker uses)
 *   - LAN signalling: `startLanHostServer` + `connectLanJoinerTransport`
 *     (real WebSocket, in-process, exercises @gjsify/ws over Soup)
 *   - SnapshotExchange: real op-channel round-trip
 *   - `SharedCopies.place`: real disk I/O into a per-roomId dir
 *     under `$XDG_DATA_HOME/pixelrpg-maker/shared/`
 *
 * What's faked here:
 *   - `RTCPeerConnection` — replaced with `FakeRTCPeerConnection`
 *     pairs wired via `wireChannelDelivery`. Real GStreamer
 *     webrtcbin is heavyweight to spin up in a test (needs
 *     `gst-plugins-bad` runtime + ICE infra) and the SessionService
 *     orchestration we're testing here doesn't depend on the
 *     specific transport — only on the data channels actually
 *     carrying frames in both directions.
 *   - The host's open project — a stub with one map.
 */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import {
  CHANNEL_AWARENESS,
  CHANNEL_OP,
  FakeRTCPeerConnection,
  flushMicrotasks,
  type GameProjectResource,
  PROJECT_SNAPSHOT_VERSION,
  type ProjectSnapshot,
  rtcFactoryFor,
  wireChannelDelivery,
} from '@pixelrpg/engine'
import type { DiscoveredService, LanDiscoveryEvent } from './lan-discovery-parse.ts'
import { connectLanJoinerTransport, startLanHostServer } from './lan-signalling.ts'
import { type HostingHandle, type HostingOptions, type SessionBackend, SessionService } from './session-service.ts'
import { SharedCopies } from './shared-copies.ts'

const FAKE_SNAPSHOT: ProjectSnapshot = {
  version: PROJECT_SNAPSHOT_VERSION,
  projectFilename: 'game-project.json',
  project: {
    version: '1.0.0',
    id: 'e2e-shared',
    name: 'E2E Shared Project',
    startup: { initialMapId: 'a' },
    spriteSets: [],
    maps: [{ id: 'a', name: 'A', type: 'map', path: 'maps/a.json' }],
  } as unknown as ProjectSnapshot['project'],
  maps: [
    {
      path: 'maps/a.json',
      data: {
        version: '1.0.0',
        id: 'a',
        name: 'A',
        columns: 8,
        rows: 8,
        tileWidth: 16,
        tileHeight: 16,
        layers: [{ id: 'g', name: 'G', type: 'tile', plane: 'ground', data: [] }],
        spriteSets: [],
      } as unknown as ProjectSnapshot['maps'][number]['data'],
    },
  ],
  spriteSets: [],
}

/** The host's open project, as far as a copy of it needs one. */
const openProject = () => {
  const maps = new Map(
    FAKE_SNAPSHOT.project.maps.map(({ id }) => [
      id,
      { mapData: FAKE_SNAPSHOT.maps.find((m) => m.path.endsWith(`${id}.json`))?.data },
    ]),
  )
  return {
    data: FAKE_SNAPSHOT.project,
    path: '/tmp/session-service-e2e/game-project.json',
    maps,
    loadMap: async (id: string) => maps.get(id),
    missingPictures: () => [],
  } as unknown as GameProjectResource
}

/**
 * Real-LAN-signalling SessionBackend that uses the production
 * `startLanHostServer` + `connectLanJoinerTransport`. Tests
 * construct two of these (one per SessionService instance) and
 * link them via the joiner-side `connectLan` pointing at the
 * host's bound port.
 */
class LanLoopbackBackend implements SessionBackend {
  private hostHandle: {
    close(): Promise<void>
    port: number
    peerCallbacks: Array<(t: import('@pixelrpg/engine').SignallingTransport) => void>
  } | null = null
  private discoveryListeners = new Set<(event: LanDiscoveryEvent) => void>()

  /** Mock LAN browse — fed manually by `simulateDiscovery`. */
  startBrowsing(onEvent: (event: LanDiscoveryEvent) => void): void {
    this.discoveryListeners.add(onEvent)
  }

  stopBrowsing(): void {
    this.discoveryListeners.clear()
  }

  /**
   * Mimic Avahi's `resolved` discovery for a peer that's hosting
   * on `host:port`. Tests call this once the host's
   * `startHosting` promise resolves so the joiner can pick it up
   * via `joinByRoomId`'s LAN-shortcut cache.
   */
  simulateDiscovery(service: DiscoveredService): void {
    for (const listener of this.discoveryListeners) listener({ kind: 'resolved', service })
  }

  async startHosting(opts: HostingOptions): Promise<HostingHandle> {
    const peerCallbacks: Array<(t: import('@pixelrpg/engine').SignallingTransport) => void> = []
    const server = await startLanHostServer({
      port: 0,
      host: '127.0.0.1',
      onPeerConnected: (transport) => {
        for (const cb of peerCallbacks) cb(transport)
      },
    })
    this.hostHandle = {
      port: server.address.port,
      peerCallbacks,
      close: () => server.close(),
    }
    return {
      port: server.address.port,
      onPeerConnected: (cb) => {
        peerCallbacks.push(cb)
      },
      setVisible() {},
      renamed() {},
      close: async () => {
        const handle = this.hostHandle
        this.hostHandle = null
        if (handle) await handle.close()
        void opts
      },
    }
  }

  async connectLan(host: string, port: number): Promise<import('@pixelrpg/engine').SignallingTransport> {
    return connectLanJoinerTransport(host, port)
  }

  async connectRelay(): Promise<import('@pixelrpg/engine').SignallingTransport> {
    throw new Error('LanLoopbackBackend: relay path not wired in tests')
  }
}

interface PairedRtcs {
  hostPc: FakeRTCPeerConnection
  joinerPc: FakeRTCPeerConnection
  /** Wire both sides' data channels — must run AFTER host has called createDataChannel. */
  wireChannels(): void
}

/**
 * Build two paired FakeRTCPeerConnections so the host's "op" /
 * "awareness" channels deliver to the joiner's `ondatachannel`-
 * provisioned channels and vice-versa. Each test gets a fresh
 * pair; the factories returned wrap the right pc for each side
 * so SessionService → CollabSession → PeerSession constructs the
 * exact instance we control.
 */
function newPairedRtcs(): {
  hostFactory: ReturnType<typeof rtcFactoryFor>
  joinerFactory: ReturnType<typeof rtcFactoryFor>
  paired: PairedRtcs
} {
  const hostPc = new FakeRTCPeerConnection()
  const joinerPc = new FakeRTCPeerConnection()
  return {
    hostFactory: rtcFactoryFor(hostPc),
    joinerFactory: rtcFactoryFor(joinerPc),
    paired: {
      hostPc,
      joinerPc,
      wireChannels() {
        const hostOp = hostPc.channels.find((c) => c.label === CHANNEL_OP)
        const hostAwareness = hostPc.channels.find((c) => c.label === CHANNEL_AWARENESS)
        if (!hostOp || !hostAwareness) {
          throw new Error('paired-rtc: host has not created its data channels yet')
        }
        const joinerOp = joinerPc.simulateIncomingChannel(CHANNEL_OP)
        const joinerAwareness = joinerPc.simulateIncomingChannel(CHANNEL_AWARENESS)
        wireChannelDelivery(hostOp, joinerOp)
        wireChannelDelivery(hostAwareness, joinerAwareness)
        hostOp.open()
        hostAwareness.open()
        joinerOp.open()
        joinerAwareness.open()
      },
    },
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('SessionService E2E (host startHosting + joiner joinByRoomId, real LAN signalling)', async () => {
      await it('completes the full join flow — snapshot arrives, sandbox is written, the copy is opened and both are connected', async () => {
        // — Set up paired RTC factories so the data channels actually
        //   carry frames between host and joiner (FakeRTCPeerConnection's
        //   are otherwise islands).
        const { hostFactory, joinerFactory, paired } = newPairedRtcs()

        const hostBackend = new LanLoopbackBackend()
        const host = new SessionService(openProject, hostBackend, 'host-peer', 1_000, 2_000, hostFactory)

        const folder = GLib.dir_make_tmp('pixelrpg-copies-XXXXXX')
        const copies = new SharedCopies(() => folder)
        const joinerBackend = new LanLoopbackBackend()
        const joiner = new SessionService(
          () => null,
          joinerBackend,
          'joiner-peer',
          1_000,
          2_000,
          joinerFactory,
          undefined,
          undefined,
          copies,
        )

        // — Host starts hosting
        const roomId = await host.startHosting({
          gameName: () => 'E2E',
          hostDisplayName: 'host-peer',
        })
        expect(host.getState().kind).toBe('hosting')
        const hostAddr = '127.0.0.1'
        const hostPort = (host.getState() as { kind: 'hosting'; port: number }).port

        // — Joiner starts browsing + receives a faked LAN-discovery
        //   event pointing at the host's bound port, so
        //   `joinByRoomId(roomId)` short-circuits through the LAN path
        joiner.startBrowsing()
        joinerBackend.simulateDiscovery({
          name: 'e2e-host',
          host: 'localhost',
          address: hostAddr,
          port: hostPort,
          txt: { room: roomId, project: 'E2E Project' } as DiscoveredService['txt'],
        })

        // — Wire the channels AFTER joiner connects (host creates them
        //   in its CollabSession constructor on `onPeerConnected`). We
        //   piggyback on the discovery listener: the joiner will call
        //   `connectLan` → host's onPeerConnected → CollabSession host
        //   constructor runs → channels exist. Then we wire delivery.
        const sandboxReady = new Promise<{
          roomId: string
          sandboxProjectPath: string
        }>((resolve) => {
          joiner.on('sandbox-project-ready', (payload) => resolve(payload))
        })

        let failed = 0
        host.on('guest-failed', () => failed++)

        // Start the join — completes asynchronously (peer.connect +
        // snapshot round-trip). We DELAY the channel wiring just long
        // enough for both CollabSessions to construct.
        const joinPromise = joiner.joinByRoomId(roomId)

        // Two microtask drains + a short delay so both peer sessions
        // are constructed and have created their channels.
        await flushMicrotasks()
        await new Promise<void>((r) => setTimeout(r, 50))
        paired.wireChannels()

        // Awareness announce + snapshot exchange should now flow.
        await joinPromise
        const payload = await sandboxReady

        // — Verify sandbox was written
        expect(payload.roomId).toBe(roomId)
        expect(payload.sandboxProjectPath).toContain(folder)
        expect(payload.sandboxProjectPath).toContain(roomId)
        expect(payload.sandboxProjectPath.endsWith('game-project.json')).toBe(true)

        expect(joiner.getState().kind).toBe('opening-copy')
        expect(host.getState().kind).toBe('connected')

        // — Nobody was told that it failed
        expect(failed).toBe(0)

        // — The window has opened the copy
        expect(joiner.copyOpened(payload.sandboxProjectPath)).toBe(true)
        expect(joiner.getState().kind).toBe('connected')

        // — Tear down cleanly
        await joiner.leaveSession()
        await host.leaveSession()
      })
    })
  })
}
