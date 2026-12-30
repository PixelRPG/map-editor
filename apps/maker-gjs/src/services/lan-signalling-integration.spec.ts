/**
 * Real end-to-end integration test for `startLanHostServer` +
 * `connectLanJoinerTransport` — actually binds a WebSocketServer
 * on port 0, connects to it, exchanges signalling frames, asserts
 * delivery in both directions.
 *
 * This is the test that catches the bind/listen/accept path of
 * the LAN signalling layer end-to-end. The existing
 * `lan-signalling.spec.ts` covers `wrapWebSocket` with fakes; this
 * one covers the whole stack:
 *
 *   - `WebSocketServer({ host, port: 0 })` actually binds
 *   - `wss.address()` returns a usable `{ host, port }` we can
 *     advertise to a joiner
 *   - `connectLanJoinerTransport(host, port)` actually connects
 *   - Frames cross both directions
 *
 * Why this is critical: the hand-test bug user reported on
 * 2026-05-30 ("Verbindung mit 127.0.0.1 ist gescheitert:
 * Verbindungsaufbau abgelehnt") is exactly the kind of regression
 * this test catches — a unit test on the wrappers passes but the
 * actual bound port doesn't match what we advertise, OR the
 * bound host doesn't accept 127.0.0.1 connections, OR @gjsify/ws
 * under GJS routes binds through Soup with surprising semantics.
 *
 * The test runs on BOTH Node (real `ws`) and GJS (`@gjsify/ws`,
 * Soup-backed). A discrepancy between the two reveals the GJS
 * Soup integration breakage; a Node-only failure reveals a
 * Node-side wire bug; a both-runtime failure reveals a code bug
 * in our wrappers.
 */

import { createConnection } from 'node:net'
import { describe, expect, it, on } from '@gjsify/unit'
import { LINE_BUSY_CODE, type SignallingMessage, type SignallingTransport } from '@pixelrpg/engine'

import { answersKnock, connectLanJoinerTransport, startLanHostServer } from './lan-signalling.ts'
import { roomKey, roomPass } from './session-advertisement.ts'

// Small helper: poll a predicate up to `timeoutMs`, return whether
// it became true. Avoids `await new Promise(setTimeout)` sprinkled
// across every test.
async function waitFor(predicate: () => boolean, timeoutMs = 20_000): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true
    await new Promise<void>((r) => setTimeout(r, 10))
  }
  return predicate()
}

export default async () => {
  await describe('LAN signalling — bind + connect end-to-end', async () => {
    await it('startLanHostServer({ port: 0 }) returns a usable bound port', async () => {
      const server = await startLanHostServer({
        port: 0,
        onPeerConnected: () => {
          /* no peer in this test */
        },
      })
      try {
        // OS-assigned ports land in the ephemeral range — exact
        // value varies by kernel, but it MUST be > 0 (zero would
        // mean "use any port" again on the next bind attempt).
        expect(server.address.port).toBeGreaterThan(0)
        expect(server.address.port).toBeLessThan(65536)
        expect(server.address.host).toBe('127.0.0.1')
      } finally {
        await server.close()
      }
    })

    await it('answers a knock, and nobody there hears of a guest', async () => {
      let guests = 0
      const server = await startLanHostServer({ port: 0, pass: 'secret', onPeerConnected: () => guests++ })
      try {
        expect(await answersKnock('127.0.0.1', server.address.port)).toBe(true)
        // The next line is there after the knock, so a guest of the knock would be counted.
        const line = await connectLanJoinerTransport('127.0.0.1', server.address.port, undefined, 'secret')
        expect(await waitFor(() => guests > 0)).toBe(true)
        expect(guests).toBe(1)
        line.close()
      } finally {
        await server.close()
      }
      expect(await answersKnock('127.0.0.1', server.address.port)).toBe(false)
    })

    await it('joiner CAN connect to the bound 127.0.0.1:port and onPeerConnected fires', async () => {
      let receivedTransport: unknown = null
      const server = await startLanHostServer({
        port: 0,
        onPeerConnected: (t) => {
          receivedTransport = t
        },
      })
      try {
        const joinerTransport = await connectLanJoinerTransport(server.address.host, server.address.port)
        const ok = await waitFor(() => receivedTransport !== null)
        expect(ok).toBe(true)
        expect(receivedTransport).not.toBeNull()
        joinerTransport.close()
      } finally {
        await server.close()
      }
    })

    await it('says from which device somebody comes', async () => {
      const from: Array<string | undefined> = []
      const server = await startLanHostServer({ port: 0, onPeerConnected: (_, address) => from.push(address) })
      try {
        const guest = await connectLanJoinerTransport('127.0.0.1', server.address.port)
        expect(await waitFor(() => from.length === 1)).toBe(true)
        expect(from[0]).toBe('127.0.0.1')
        guest.close()
      } finally {
        await server.close()
      }
    })

    await it('lets nobody in who does not know the code', async () => {
      const lines: SignallingTransport[] = []
      const server = await startLanHostServer({
        port: 0,
        pass: roomPass('ukiu8fi3'),
        onPeerConnected: (line) => lines.push(line),
      })
      const { host, port } = server.address
      try {
        for (const pass of ['', roomPass('ukiu8fi4'), roomKey('ukiu8fi3')]) {
          const stranger = await connectLanJoinerTransport(host, port, undefined, pass)
          const code = await new Promise<number>((resolve) => stranger.onClose?.(resolve))
          expect(code).toBe(1008)
        }
        expect(lines).toHaveLength(0)
        const guest = await connectLanJoinerTransport(host, port, undefined, roomPass('ukiu8fi3'))
        expect(await waitFor(() => lines.length === 1)).toBe(true)
        guest.close()
      } finally {
        await server.close()
      }
    })

    await it('lets the next one in as soon as the host has hung up on the last', async () => {
      const lines: SignallingTransport[] = []
      const server = await startLanHostServer({ port: 0, onPeerConnected: (line) => lines.push(line) })
      // A guest whose Wi-Fi went away: on the line, but it answers nothing, the closing neither.
      const vanished = createConnection(server.address.port, server.address.host)
      vanished.on('error', () => {})
      const knock = [
        'GET / HTTP/1.1',
        'Host: 127.0.0.1',
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version: 13',
      ]
      vanished.on('connect', () => vanished.write(`${knock.join('\r\n')}\r\n\r\n`))
      try {
        expect(await waitFor(() => lines.length === 1)).toBe(true)
        lines[0].close()
        const next = await connectLanJoinerTransport(server.address.host, server.address.port)
        expect(await waitFor(() => lines.length === 2)).toBe(true)
        next.close()
      } finally {
        vanished.destroy()
        await server.close()
      }
    })

    // The two "frame delivers" tests run on Node only. Under GJS
    // they currently TIME OUT — `@gjsify/ws`'s same-process
    // loopback-to-loopback message delivery is broken (the
    // wire-level Autobahn test suite passes against an external
    // server, but two WebSocket endpoints inside ONE GJS process
    // don't see each other's frames). Tracked as a gjsify
    // upstream bug — until that's fixed, these tests live as a
    // permanent reminder. The Node side validates our wrapper +
    // wire format is correct.
    await on('Node.js', async () => {
      await it('host → joiner SDP frame delivers correctly', async () => {
        let serverTransport: import('@pixelrpg/engine').SignallingTransport | null = null
        const server = await startLanHostServer({
          port: 0,
          onPeerConnected: (t) => {
            serverTransport = t
          },
        })
        try {
          const joinerTransport = await connectLanJoinerTransport(server.address.host, server.address.port)
          await waitFor(() => serverTransport !== null)
          if (!serverTransport) throw new Error('peer never connected')

          const joinerInbound: SignallingMessage[] = []
          joinerTransport.onMessage((m) => joinerInbound.push(m))

          ;(serverTransport as import('@pixelrpg/engine').SignallingTransport).send({
            type: 'sdp',
            payload: { type: 'offer', sdp: 'fake-offer' },
          })

          const got = await waitFor(() => joinerInbound.length > 0)
          expect(got).toBe(true)
          expect(joinerInbound[0]).toStrictEqual({
            type: 'sdp',
            payload: { type: 'offer', sdp: 'fake-offer' },
          })

          joinerTransport.close()
        } finally {
          await server.close()
        }
      })

      await it('joiner → host SDP frame delivers correctly', async () => {
        let serverTransport: import('@pixelrpg/engine').SignallingTransport | null = null
        const server = await startLanHostServer({
          port: 0,
          onPeerConnected: (t) => {
            serverTransport = t
          },
        })
        try {
          const joinerTransport = await connectLanJoinerTransport(server.address.host, server.address.port)
          await waitFor(() => serverTransport !== null)
          if (!serverTransport) throw new Error('peer never connected')

          const hostInbound: SignallingMessage[] = []
          ;(serverTransport as import('@pixelrpg/engine').SignallingTransport).onMessage((m) => hostInbound.push(m))

          joinerTransport.send({
            type: 'sdp',
            payload: { type: 'answer', sdp: 'fake-answer' },
          })

          const got = await waitFor(() => hostInbound.length > 0)
          expect(got).toBe(true)
          expect(hostInbound[0]).toStrictEqual({
            type: 'sdp',
            payload: { type: 'answer', sdp: 'fake-answer' },
          })

          joinerTransport.close()
        } finally {
          await server.close()
        }
      })
    })

    await it('has a line for everybody, and tells whom the session does not take why', async () => {
      const lines: SignallingTransport[] = []
      const server = await startLanHostServer({ port: 0, onPeerConnected: (line) => lines.push(line) })
      try {
        const first = await connectLanJoinerTransport(server.address.host, server.address.port)
        const second = await connectLanJoinerTransport(server.address.host, server.address.port)
        await waitFor(() => lines.length === 2)
        let code = 0
        second.onClose?.((why) => {
          code = why
        })
        lines[1].close(LINE_BUSY_CODE)
        await waitFor(() => code !== 0)
        expect(code).toBe(LINE_BUSY_CODE)
        const heard: string[] = []
        lines[0].onMessage(({ type }) => heard.push(type))
        first.send({ type: 'bye' })
        expect(await waitFor(() => heard.length > 0)).toBe(true)
        first.close()
      } finally {
        await server.close()
      }
    })
  })

  await describe('LAN signalling — diagnostics for the hand-test connect-refused bug', async () => {
    /**
     * The reported bug:
     *   "Could not join: Gio.IOErrorEnum: Verbindung mit 127.0.0.1
     *    ist gescheitert: Verbindungsaufbau abgelehnt"
     *
     * If this test passes on Node but fails on GJS, the bug lives
     * in `@gjsify/ws`'s WebSocketServer bind path under Soup. If
     * it passes on both, the bug is elsewhere (e.g.
     * `lan-session-backend.ts` doesn't await the listen barrier,
     * or Avahi advertises a different port than the actual bind).
     */
    await it('bind → tcp-connect → close cycle works without ECONNREFUSED', async () => {
      const server = await startLanHostServer({
        port: 0,
        onPeerConnected: () => {
          /* no peer state recorded */
        },
      })
      try {
        const joiner = await connectLanJoinerTransport(server.address.host, server.address.port)
        joiner.close()
      } finally {
        await server.close()
      }
    })
  })
}
