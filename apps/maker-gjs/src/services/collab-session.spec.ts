/**
 * Tests for {@link CollabSession.start} — specifically the
 * "wait-for-connected" deadline introduced in this PR.
 *
 * Why a separate test file (and not a section of collab-session-
 * e2e.spec): this suite isolates the negotiation logic with fakes,
 * so a regression in the timeout-wait code path can be diagnosed
 * without spinning up real WebSockets. The e2e spec covers the
 * happy-path with real transports.
 *
 * Regression coverage for the 2026-05-30 hand-test bug: joiner
 * WebSocket opens, peer.connect() resolves (ICE gathering started),
 * BUT the data channels never reach `open` because the host never
 * answered. Pre-fix: CollabSession.start() resolved successfully
 * and requestSnapshot hung forever. Post-fix: start() rejects with
 * a CollabTimeoutError naming "reach connected state".
 */

import { describe, expect, it, on } from '@gjsify/unit'
import {
  CHANNEL_AWARENESS,
  CHANNEL_OP,
  chunkMapCreate,
  type Command,
  type DecodedOperation,
  createSnapshotChunkOp,
  type Engine,
  FakeRTCPeerConnection,
  type GameProjectResource,
  InMemoryTransport,
  type MapCreatePayload,
  type Operation,
  PROJECT_SNAPSHOT_VERSION,
  type ProjectOp,
  type ProjectSnapshot,
  rtcFactoryFor,
  type SignallingMessage,
  type SignallingTransport,
  wireChannelDelivery,
} from '@pixelrpg/engine'
import { EventEmitter as ExEventEmitter } from 'excalibur'

import { CollabTimeoutError } from './collab-log.ts'
import { CollabSession } from './collab-session.ts'

/**
 * Bare-minimum signalling transport: send goes nowhere, no inbound
 * messages ever arrive. Used to model the "host never replies"
 * symptom from the 2026-05-30 hand-test.
 */
function silentTransport(): SignallingTransport & { sent: SignallingMessage[]; closed: boolean } {
  const sent: SignallingMessage[] = []
  let closed = false
  let handler: ((m: SignallingMessage) => void) | null = null
  return {
    send: (m) => {
      sent.push(m)
    },
    onMessage: (h) => {
      handler = h
    },
    close: () => {
      closed = true
    },
    get sent() {
      return sent
    },
    get closed() {
      return closed
    },
    // Expose handler for tests that want to inject inbound messages
    // — unused in this suite, but documents the shape.
    triggerInbound: (m: SignallingMessage) => handler?.(m),
  } as never
}

export default async () => {
  await describe('CollabSession.start (peer-connect deadline)', async () => {
    await it('REGRESSION (2026-05-30): joiner whose host never answers rejects with CollabTimeoutError', async () => {
      const transport = silentTransport()
      const pc = new FakeRTCPeerConnection()
      const session = new CollabSession({
        role: 'joiner',
        signalling: transport,
        peerId: 'joiner-test',
        peerConnectTimeoutMs: 100,
        rtcFactory: rtcFactoryFor(pc),
      })
      let caught: unknown = null
      const t0 = Date.now()
      try {
        await session.start()
      } catch (err) {
        caught = err
      }
      const elapsed = Date.now() - t0
      expect(caught instanceof CollabTimeoutError).toBe(true)
      const timeoutErr = caught as CollabTimeoutError
      expect(timeoutErr.timeoutMs).toBe(100)
      // The deadline fires on the wait-for-connected leg, not the
      // peer.connect() leg — for joiners peer.connect() resolves
      // instantly (no SDP to send), so the connected-wait is what
      // exceeded the budget.
      expect(timeoutErr.operation).toMatch(/CollabSession/)
      expect(elapsed).toBeGreaterThanOrEqual(95)
      expect(elapsed).toBeLessThan(1_500)
      session.close('test')
    })

    await it('host whose joiner never answers rejects with CollabTimeoutError', async () => {
      const transport = silentTransport()
      const pc = new FakeRTCPeerConnection()
      const session = new CollabSession({
        role: 'host',
        signalling: transport,
        peerId: 'host-test',
        peerConnectTimeoutMs: 100,
        rtcFactory: rtcFactoryFor(pc),
      })
      let caught: unknown = null
      try {
        await session.start()
      } catch (err) {
        caught = err
      }
      expect(caught instanceof CollabTimeoutError).toBe(true)
      // Host actually sends an SDP offer — verify it went out
      // before the timeout fired, so we know the host code path
      // started the negotiation properly.
      expect(transport.sent.some((m) => m.type === 'sdp')).toBe(true)
      session.close('test')
    })

    await it('resolves when both data channels open before the deadline', async () => {
      // Build a working pair via InMemoryTransport + open channels
      // synchronously after construction. CollabSession.start() should
      // race the connected-wait against the deadline and win.
      const hostTransport = new InMemoryTransport()
      const joinerTransport = new InMemoryTransport()
      hostTransport.other = joinerTransport
      joinerTransport.other = hostTransport

      const hostPc = new FakeRTCPeerConnection()
      const joinerPc = new FakeRTCPeerConnection()
      const hostSession = new CollabSession({
        role: 'host',
        signalling: hostTransport,
        peerId: 'host-ok',
        peerConnectTimeoutMs: 1_000,
        rtcFactory: rtcFactoryFor(hostPc),
      })
      const joinerSession = new CollabSession({
        role: 'joiner',
        signalling: joinerTransport,
        peerId: 'joiner-ok',
        peerConnectTimeoutMs: 1_000,
        rtcFactory: rtcFactoryFor(joinerPc),
      })

      const hostStarted = hostSession.start()
      const joinerStarted = joinerSession.start()
      // Drain microtasks so SDP exchange happens.
      await new Promise<void>((r) => setTimeout(r, 0))
      // Now open the data channels — host already created them in
      // its constructor; the joiner needs them simulated as inbound.
      const hostOpChannel = hostPc.channels.find((c) => c.label === CHANNEL_OP)!
      const hostAwarenessChannel = hostPc.channels.find((c) => c.label === CHANNEL_AWARENESS)!
      const joinerOpChannel = joinerPc.simulateIncomingChannel(CHANNEL_OP)
      const joinerAwarenessChannel = joinerPc.simulateIncomingChannel(CHANNEL_AWARENESS)
      wireChannelDelivery(hostOpChannel, joinerOpChannel)
      wireChannelDelivery(hostAwarenessChannel, joinerAwarenessChannel)
      hostOpChannel.open()
      hostAwarenessChannel.open()
      joinerOpChannel.open()
      joinerAwarenessChannel.open()

      await hostStarted
      await joinerStarted
      expect(hostSession.isConnected()).toBe(true)
      expect(joinerSession.isConnected()).toBe(true)
      hostSession.close('test')
      joinerSession.close('test')
    })

    await it('rejects when the peer transitions to "closed" before connected', async () => {
      const transport = silentTransport()
      const pc = new FakeRTCPeerConnection()
      const session = new CollabSession({
        role: 'joiner',
        signalling: transport,
        peerId: 'joiner-closed',
        peerConnectTimeoutMs: 5_000,
        rtcFactory: rtcFactoryFor(pc),
      })
      const started = session.start()
      // Microtask drain so peer.connect() runs and waitForConnected
      // subscribes.
      await new Promise<void>((r) => setTimeout(r, 0))
      // Force-close the peer before any channel opens.
      session.peer.close('mid-handshake')

      let caught: unknown = null
      try {
        await started
      } catch (err) {
        caught = err
      }
      expect(caught instanceof Error).toBe(true)
      const errMsg = (caught as Error).message
      // Either the connected-wait detects the closed transition OR
      // the underlying peer.connect() rejects — both paths produce
      // a non-empty message that doesn't reduce to "{}".
      expect(errMsg.length).toBeGreaterThan(0)
      expect(errMsg).not.toBe('{}')
    })
  })

  await describe('CollabSession while no engine is there', async () => {
    /** What an engine has to offer a session, with a list of what was done to it. */
    function makeMockEngine() {
      const applied: Command[] = []
      const reverted: Command[] = []
      const guest: boolean[] = []
      const engine = {
        setGuest: (isGuest: boolean) => void guest.push(isGuest),
        setWatched: () => {},
        events: new ExEventEmitter(),
        currentMapId: 'room',
        whenSettled: () => null,
        isStroking: () => false,
        releaseMap: () => {},
        applyRemote: ({ command, direction }: DecodedOperation) => {
          ;(direction === 'revert' ? reverted : applied).push(command)
        },
        onPointerMoved: () => () => {},
        onSelectionChanged: () => () => {},
      }
      return { engine: engine as unknown as Engine, applied, reverted, guest }
    }

    function makeJoinerSession(): CollabSession {
      return new CollabSession({
        role: 'joiner',
        signalling: silentTransport(),
        peerId: 'joiner-buffer',
        peerConnectTimeoutMs: 100,
        rtcFactory: rtcFactoryFor(new FakeRTCPeerConnection()),
      })
    }

    function paintOp(seq: number, overrides: Partial<Operation> = {}): Operation {
      return {
        kind: 'tile.paint',
        payload: { layerId: 'ground', tileX: seq, tileY: 0, spriteId: 1, previousSprites: [] },
        peerId: 'host-peer',
        seq,
        mapId: 'room',
        ...overrides,
      }
    }

    await it('tells the engine that a joiner is a guest, until the session ends', async () => {
      const { engine, guest } = makeMockEngine()
      const session = makeJoinerSession()
      session.setEngine(engine)
      expect(guest).toStrictEqual([true])
      session.close()
      expect(guest).toStrictEqual([true, false])
    })

    await it('keeps map edits until an engine is there and applies them in the order they came', async () => {
      const session = makeJoinerSession()
      const projectOps: ProjectOp[] = []
      session.onProjectOpReceived = (op) => {
        projectOps.push(op)
      }

      session.peer.events.emit('op-received', { op: paintOp(0) })
      session.peer.events.emit('op-received', { op: paintOp(1) })
      session.peer.events.emit('op-received', { op: paintOp(2, { direction: 'revert' }) })
      // Own echo — must not be kept.
      session.peer.events.emit('op-received', { op: paintOp(3, { peerId: 'joiner-buffer' }) })
      // Project op — handled by its own sink, is no map edit.
      session.peer.events.emit('op-received', {
        op: { kind: '__project/entity.remove', payload: { id: 'x' }, peerId: 'host-peer', seq: 4 },
      })

      const { engine, applied, reverted } = makeMockEngine()
      session.setEngine(engine)

      expect(applied).toHaveLength(2)
      expect(applied.map((c) => (c.payload as { tileX: number }).tileX)).toStrictEqual([0, 1])
      expect(reverted).toHaveLength(1)
      expect((reverted[0]?.payload as { tileX: number }).tileX).toBe(2)
      expect(projectOps).toHaveLength(1)

      // From here on they go straight in.
      session.peer.events.emit('op-received', { op: paintOp(5) })
      expect(applied).toHaveLength(3)
      session.close('test')
    })

    await it('drops what the copy of the game holds already', async () => {
      const session = makeJoinerSession()

      // Resolve a snapshot request carrying the host's watermark:
      // ops with seq < 2 were applied before capture began.
      const snapshot: ProjectSnapshot = {
        version: PROJECT_SNAPSHOT_VERSION,
        projectFilename: 'game-project.json',
        project: { id: 'p' } as ProjectSnapshot['project'],
        maps: [],
        spriteSets: [],
        opWatermark: { peerId: 'host-peer', nextSeq: 2 },
      }
      const pending = session.requestSnapshot(1_000)
      // Edits made while the host reads its files overtake the copy; two are in it.
      for (const seq of [0, 1, 2]) session.peer.events.emit('op-received', { op: paintOp(seq) })
      session.peer.events.emit('op-received', {
        op: createSnapshotChunkOp({
          peerId: 'host-peer',
          seq: 0,
          chunkIndex: 0,
          totalChunks: 1,
          data: JSON.stringify(snapshot),
        }),
      })
      const received = await pending
      expect(received.opWatermark?.nextSeq).toBe(2)
      // The host sends in order: what follows the copy is newer than it.
      session.peer.events.emit('op-received', { op: paintOp(3) })

      const { engine, applied } = makeMockEngine()
      session.setEngine(engine)

      expect(applied.map((c) => (c.payload as { tileX: number }).tileX)).toStrictEqual([2, 3])
      session.close('test')
    })

    // Node has a stub for the folder of the project.
    await on('Gjs', async () => {
      await it('waits for a sheet that comes while somebody who is back proves who they are', async () => {
        const spriteSets = new Map<string, unknown>()
        const refs: { id: string; path: string }[] = []
        const resource = {
          path: '/nowhere/game-project.json',
          data: { id: 'p', maps: [], spriteSets: refs },
          maps: new Map(),
          spriteSets,
          missingPictures: () => [],
          resolvePath: () => '/nowhere/new.json',
        } as unknown as GameProjectResource
        const session = new CollabSession({
          role: 'host',
          peerId: 'host',
          signalling: silentTransport(),
          rtcFactory: rtcFactoryFor(new FakeRTCPeerConnection()),
          project: () => resource,
        })
        const [link] = session['links']
        let proven = () => {}
        link.proof = new Promise<void>((resolve) => {
          proven = resolve
        })
        const copy = session.capture(link)
        await new Promise((r) => setTimeout(r, 20))
        refs.push({ id: 'new', path: './spritesets/new.json' })
        link.proof = null
        proven()
        await new Promise((r) => setTimeout(r, 20))
        spriteSets.set('new', { data: { id: 'new', name: 'New' } })
        expect((await copy)?.spriteSets.map(({ data }) => data.name)).toStrictEqual(['New'])
        session.close('test')
      })
    })

    await it('close() forgets what waits, and takes no engine any more', async () => {
      const session = makeJoinerSession()
      session.peer.events.emit('op-received', { op: paintOp(0) })
      session.close('test')
      const { engine, applied } = makeMockEngine()
      session.setEngine(engine)
      expect(applied).toHaveLength(0)
    })

    await it('buffers project ops received before the sink is registered, then drains on set', async () => {
      // Joiner window: ops arrive between start() and ProjectStore
      // registering its sink (after the snapshot + sandbox project load).
      // Pre-fix these were dropped → silent cast/library/sprite-set desync.
      const session = makeJoinerSession()
      const op = (id: string, seq: number): ProjectOp => ({
        kind: '__project/entity.remove',
        payload: { entityId: id },
        peerId: 'host-peer',
        seq,
      })

      // No onProjectOpReceived sink yet — these must be buffered.
      session.peer.events.emit('op-received', { op: op('a', 0) })
      session.peer.events.emit('op-received', { op: op('b', 1) })
      // Own echo is still ignored, even while buffering.
      session.peer.events.emit('op-received', { op: { ...op('self', 2), peerId: 'joiner-buffer' } })

      const received: ProjectOp[] = []
      session.onProjectOpReceived = (o) => received.push(o)

      // Registering the sink drained the buffer, in arrival order.
      expect(received.map((o) => (o.payload as { entityId: string }).entityId)).toStrictEqual(['a', 'b'])

      // Live ops after registration flow straight through.
      session.peer.events.emit('op-received', { op: op('c', 3) })
      expect(received.map((o) => (o.payload as { entityId: string }).entityId)).toStrictEqual(['a', 'b', 'c'])
      session.close('test')
    })

    await it('reassembles a chunked map-create and buffers it until the sink is set', async () => {
      // A map-create is a `__project/*` kind, so it would otherwise land
      // on the project sink as a raw chunk and never become a map.
      const session = makeJoinerSession()
      const payload: MapCreatePayload = {
        reference: { id: 'cave', path: './maps/cave.json', type: 'map', name: 'Cave' },
        mapData: {
          id: 'cave',
          name: 'Cave',
          version: '1.0.0',
          tileWidth: 16,
          tileHeight: 16,
          columns: 40,
          rows: 30,
          spriteSets: [],
          layers: [{ id: 'layer_0', name: 'Background', visible: true, sprites: new Array(20_000).fill(0) }],
        } as unknown as MapCreatePayload['mapData'],
      }
      const chunks = chunkMapCreate({ transferId: 'host-peer:0', payload })
      expect(chunks.length).toBeGreaterThan(1)

      const projectOps: ProjectOp[] = []
      session.onProjectOpReceived = (o) => projectOps.push(o)

      // No map-create sink yet — the completed transfer must be buffered.
      chunks.forEach((chunk, i) => {
        session.peer.events.emit('op-received', { op: { ...chunk, peerId: 'host-peer', seq: i } })
      })
      expect(projectOps).toHaveLength(0)

      const received: MapCreatePayload[] = []
      session.onMapCreateReceived = (p) => received.push(p)
      expect(received).toHaveLength(1)
      expect(received[0].reference.id).toBe('cave')
      expect(received[0].mapData.layers[0].sprites.length).toBe(20_000)
      session.close('test')
    })
  })
}
