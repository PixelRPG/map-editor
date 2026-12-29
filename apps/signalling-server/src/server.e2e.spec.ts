import { type ChildProcessByStdio, spawn } from 'node:child_process'
import { resolve } from 'node:path'
import type { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, on } from '@gjsify/unit'
import WebSocket from 'ws'

/**
 * End-to-end smoke test: spawn the built GJS bundle and have two
 * `ws.WebSocket` clients walk through the full join → relay → bye
 * cycle. Proves the gjsify Soup-backed server actually shakes hands
 * with a `ws`-client. The Node-runtime path runs this against the
 * built GJS bundle; the GJS-runtime path is skipped because the
 * test machinery spawns the same bundle the runner is already in.
 *
 * Top-level subprocess setup runs before the `describe` so failures
 * surface as a clean test-file abort — @gjsify/unit has no
 * `beforeAll` / `afterAll` hooks; the `try { describe } finally
 * { teardown }` pattern fills the gap.
 */

export default async () => {
  await on('Node.js', async () => {
    const HERE = fileURLToPath(new URL('.', import.meta.url))
    const BUNDLE = resolve(HERE, '..', 'org.pixelrpg.signalling-server')
    /**
     * Port chosen per test run from a random ephemeral slot to dodge
     * "still bound from the previous run after a crashed teardown"
     * surprises during dev — CI re-uses the same value across runs
     * but always gets a fresh process so it's irrelevant there.
     */
    const PORT = 18000 + Math.floor(Math.random() * 1000)

    type ServerProcess = ChildProcessByStdio<null, Readable, Readable>
    const child: ServerProcess = spawn(BUNDLE, [], {
      env: {
        ...process.env,
        PIXELRPG_SIGNALLING_HOST: '127.0.0.1',
        PIXELRPG_SIGNALLING_PORT: String(PORT),
        PIXELRPG_SIGNALLING_LOG: 'quiet',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stderrBuf = ''
    child.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString()
    })
    child.on('error', (err: Error) => {
      throw new Error(`spawn failed: ${err.message}`)
    })

    try {
      // Probe the port via a TCP connect — more robust than scraping
      // stdout for the "listening" log line, which the quiet log level omits.
      await waitForServer(PORT, stderrBuf)

      await describe('signalling-server end-to-end', async () => {
        await it('relays an SDP frame from host to joiner and an ICE frame back', async () => {
          const room = 'e2e-relay'
          const host = await openSocket(`ws://127.0.0.1:${PORT}/room/${room}?role=host`)
          const joiner = await openSocket(`ws://127.0.0.1:${PORT}/room/${room}?role=joiner`)

          const hostRecvd = collectMessages(host)
          const joinerRecvd = collectMessages(joiner)

          // The server's `connection` handler runs after the client's
          // `open` event due to async `verifyClient`; give the room
          // bookkeeping a tick to catch up before sending.
          await new Promise((r) => setTimeout(r, 100))

          host.send(
            JSON.stringify({ guest: 1, message: { type: 'sdp', payload: { sdp: 'fake-offer', type: 'offer' } } }),
          )
          joiner.send(JSON.stringify({ type: 'ice-candidate', payload: { candidate: 'fake-candidate' } }))

          await waitFor(() => hostRecvd.frames.length >= 1 && joinerRecvd.frames.length >= 1, 20_000)

          expect(joinerRecvd.frames).toStrictEqual([
            JSON.stringify({ type: 'sdp', payload: { sdp: 'fake-offer', type: 'offer' } }),
          ])
          expect(hostRecvd.frames.at(-1)).toBe(
            JSON.stringify({ guest: 1, message: { type: 'ice-candidate', payload: { candidate: 'fake-candidate' } } }),
          )

          host.close()
          joiner.close()
        })

        await it('rejects a second peer claiming the host slot in an occupied room', async () => {
          const room = 'e2e-conflict'
          const host = await openSocket(`ws://127.0.0.1:${PORT}/room/${room}?role=host`)
          const second = new WebSocket(`ws://127.0.0.1:${PORT}/room/${room}?role=host`)

          const closeCode = await new Promise<number>((resolveCode) => {
            second.on('close', (code) => resolveCode(code))
          })
          expect(closeCode).toBe(1008)
          host.close()
        })

        await it('tells a guest that there is no such room, or that it is full', async () => {
          const url = `ws://127.0.0.1:${PORT}/room/e2e-guests`
          expect(await closeCodeOf(new WebSocket(`${url}?role=joiner`))).toBe(4004)
          const host = await openSocket(`${url}?role=host`)
          const { frames } = collectMessages(host)
          const guests = await Promise.all(Array.from({ length: 8 }, () => openSocket(`${url}?role=joiner`)))
          await waitFor(() => frames.length === 8, 5_000)
          expect(await closeCodeOf(new WebSocket(`${url}?role=joiner`))).toBe(4013)
          // They came at the same moment, so guest 1 of the host can be any of these.
          const ends = guests.map(closeCodeOf)
          host.send(JSON.stringify({ guest: 1, close: 4004 }))
          expect(await Promise.race(ends)).toBe(4004)
          host.close()
          expect((await Promise.all(ends)).sort()).toStrictEqual([4004, ...Array(7).fill(4010)])
        })

        await it('passes on what belongs to finding each other, and nothing else', async () => {
          const url = `ws://127.0.0.1:${PORT}/room/e2e-types`
          const host = await openSocket(`${url}?role=host`)
          const joiner = await openSocket(`${url}?role=joiner`)
          const { frames } = collectMessages(host)
          for (const type of ['chat', 'bye']) joiner.send(JSON.stringify({ type }))
          await waitFor(() => frames.some((frame) => frame.includes('message')), 5_000)
          expect(frames.filter((frame) => frame.includes('message'))).toStrictEqual([
            '{"guest":1,"message":{"type":"bye"}}',
          ])
          host.close()
        })

        await it('hangs up on a frame that is too big, and on too many of them', async () => {
          const url = `ws://127.0.0.1:${PORT}/room/e2e-flood`
          const big = await openSocket(`${url}?role=host`)
          const bigEnds = closeCodeOf(big)
          big.send(JSON.stringify({ type: 'sdp', payload: 'x'.repeat(70_000) }))
          expect(await bigEnds).toBe(1009)
          const many = await openSocket(`${url}-many?role=host`)
          const manyEnds = closeCodeOf(many)
          for (let i = 0; i < 400; i++) many.send('{"type":"here"}')
          expect(await manyEnds).toBe(4029)
        })

        await it('rejects an upgrade with an invalid role query', async () => {
          const ws = new WebSocket(`ws://127.0.0.1:${PORT}/room/foo?role=spectator`)
          const status = await new Promise<number>((resolveStatus, rejectStatus) => {
            const t = setTimeout(() => rejectStatus(new Error('no response')), 20_000)
            ws.on('unexpected-response', (_req, res) => {
              clearTimeout(t)
              resolveStatus(res.statusCode ?? 0)
            })
            ws.on('error', (e) => {
              clearTimeout(t)
              rejectStatus(e)
            })
          })
          expect(status).toBe(400)
        })

        // The last one: whoever guessed too often gets in nowhere for a minute.
        await it('hears no more of an address that guesses codes', async () => {
          const url = (room: string) => `ws://127.0.0.1:${PORT}/room/${room}`
          const host = await openSocket(`${url('e2e-secret')}?role=host`)
          const codes: number[] = []
          while (codes.length < 40 && codes.at(-1) !== 4029)
            codes.push(await closeCodeOf(new WebSocket(`${url(`guess-${codes.length}`)}?role=joiner`)))
          expect(codes.at(-1)).toBe(4029)
          expect(await closeCodeOf(new WebSocket(`${url('e2e-secret')}?role=joiner`))).toBe(4029)
          host.close()
        })
      })
    } finally {
      if (!child.killed) {
        child.kill('SIGTERM')
        await new Promise<void>((resolveExit) => {
          const t = setTimeout(() => child.kill('SIGKILL'), 3000)
          child.once('exit', () => {
            clearTimeout(t)
            resolveExit()
          })
        })
      }
    }
  })
}

async function waitForServer(port: number, stderrBuf: string): Promise<void> {
  const start = Date.now()
  let lastErr: unknown = null
  while (Date.now() - start < 20000) {
    try {
      const probe = new WebSocket(`ws://127.0.0.1:${port}/room/probe?role=joiner`)
      await new Promise<void>((resolveProbe, rejectProbe) => {
        const t = setTimeout(() => rejectProbe(new Error('probe timeout')), 500)
        probe.once('open', () => {
          clearTimeout(t)
          probe.close()
          resolveProbe()
        })
        probe.once('error', (err) => {
          clearTimeout(t)
          rejectProbe(err)
        })
      })
      return
    } catch (err) {
      lastErr = err
      await new Promise((r) => setTimeout(r, 250))
    }
  }
  throw new Error(`server never accepted a probe connection — last error: ${String(lastErr)}\nstderr: ${stderrBuf}`)
}

function closeCodeOf(ws: WebSocket): Promise<number> {
  return new Promise((resolveCode, rejectCode) => {
    const t = setTimeout(() => rejectCode(new Error('the relay did not hang up')), 10_000)
    ws.on('close', (code) => {
      clearTimeout(t)
      resolveCode(code)
    })
    ws.on('error', () => {})
  })
}

async function openSocket(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url)
  await new Promise<void>((resolveOpen, rejectOpen) => {
    const t = setTimeout(() => rejectOpen(new Error(`open timeout: ${url}`)), 20_000)
    ws.once('open', () => {
      clearTimeout(t)
      resolveOpen()
    })
    ws.once('error', (e) => {
      clearTimeout(t)
      rejectOpen(e)
    })
  })
  return ws
}

function collectMessages(ws: WebSocket): { frames: string[] } {
  const bucket: { frames: string[] } = { frames: [] }
  ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
    const text = typeof data === 'string' ? data : data.toString()
    bucket.frames.push(text)
  })
  return bucket
}

async function waitFor(predicate: () => boolean, timeoutMs: number): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error(`waitFor timeout after ${timeoutMs}ms`)
}
