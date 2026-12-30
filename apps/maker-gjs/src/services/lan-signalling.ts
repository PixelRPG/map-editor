import { SignallingLine, type SignallingTransport } from '@pixelrpg/engine'
import { WebSocket, WebSocketServer, type WebSocketServer as WsServer } from 'ws'

import { CollabTimeoutError, scopedLogger, withTimeout } from './collab-log.ts'

const log = scopedLogger('lan-signalling')

/**
 * Mirror of the engine's `__PIXELRPG_PEER_DEBUG` gate so wire-
 * level diagnostics (every raw WS frame in/out, every send error)
 * land in the same hand-test log stream as the SDP/ICE traces. Off
 * by default; the maker's main.ts flips it on for the v1 cycle.
 */
function wireDebugEnabled(): boolean {
  const g = globalThis as { __PIXELRPG_PEER_DEBUG?: unknown }
  return Boolean(g.__PIXELRPG_PEER_DEBUG)
}

function wlog(role: string, message: string): void {
  if (wireDebugEnabled()) {
    console.log(`[lan-signalling/${role}] ${message}`)
  }
}

let wrapCounter = 0

/**
 * Default deadline for the joiner-side WebSocket open handshake. Five
 * seconds is generous for LAN — the WS upgrade typically completes
 * within tens of ms — but short enough that a misconfigured host
 * surfaces an explicit `CollabTimeoutError` instead of leaving the
 * user staring at a stalled UI.
 */
export const LAN_CONNECT_TIMEOUT_MS = 5_000

/**
 * LAN signalling — a host accepts each joiner over a plain
 * WebSocket of their own. Routes SDP / ICE / bye frames bidirectionally
 * without the room concept (every line is a pair; the relay-style
 * `apps/signalling-server` exists for cross-network sessions where
 * the two peers can't see each other on mDNS).
 *
 * Wire envelopes match `apps/signalling-server/src/types.ts` so a
 * future LAN-to-relay fallback can reuse the same parser layer
 * without translating.
 *
 * Both `LanHostTransport` and `LanJoinerTransport` implement the
 * platform-indep `SignallingTransport` interface from
 * `@pixelrpg/engine/sync`, so the same `PeerSession` constructor
 * accepts either side.
 *
 * Test strategy: `lan-signalling-wire.test.ts` covers the
 * `wrapServerSocket` / `wrapClientSocket` adapter contract using
 * fake WebSockets. The real Soup-backed ws path is GJS-only and
 * validated via the manual two-instance smoke walk-through.
 */

/**
 * The signalling messages on one `ws.WebSocket`: one per accepted peer for the
 * host, the outgoing connection for the joiner. What is read and kept is the
 * engine's {@link SignallingLine}; here are the events of the package `ws`, and
 * the log of a hand test.
 */
export function wrapWebSocket(ws: Pick<WebSocket, 'send' | 'close' | 'on'>): SignallingTransport {
  const wrapId = `#${++wrapCounter}`
  let rawFrameCount = 0
  const line = new SignallingLine(ws, (message) => wlog(wrapId, message))

  wlog(wrapId, 'wrapped (handler-null; buffering)')

  ws.on('message', (raw: Buffer | string, isBinary?: boolean) => {
    rawFrameCount++
    const text = typeof raw === 'string' ? raw : raw.toString()
    // Every frame, also one that is dropped: without this line the fault is in
    // @gjsify/ws or libsoup, and not in here.
    wlog(
      wrapId,
      `raw frame #${rawFrameCount} (binary=${isBinary === true}, len=${text.length}): ` +
        `${text.slice(0, 200)}${text.length > 200 ? '…' : ''}`,
    )
    if (isBinary !== true) line.frame(text)
  })

  // 1006 = cut without a word, 1008 = turned away, 1009 = message too big.
  ws.on('close', (code?: number, reason?: Buffer | string) => {
    wlog(wrapId, `ws closed (code=${code ?? '<none>'}, reason="${reason ?? ''}", delivered ${rawFrameCount} frames)`)
    line.cut(code ?? 1006)
  })

  // On @gjsify/ws an error before or during the end of the socket lands here.
  ws.on('error', (err: Error) => {
    wlog(wrapId, `ws error: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`)
  })

  return line
}

/** The WebSocket code for "policy violation". */
const WRONG_PASS_CODE = 1008

export interface LanHostServerOptions {
  port: number
  /** Bind address. Default `127.0.0.1` — set to `0.0.0.0` for LAN visibility. */
  host?: string
  /**
   * Fires once per accepted peer WebSocket. Whether that person fits in is
   * the session's to say; it closes the line with `LINE_BUSY_CODE` if not.
   * `from` is the address of their device.
   */
  onPeerConnected: (transport: SignallingTransport, from?: string) => void
  /** What a guest has to show, see `roomPass`. Without it everybody on the network could copy the game. */
  pass?: string
}

export interface LanHostServerHandle {
  readonly address: { host: string; port: number }
  close(): Promise<void>
}

/**
 * Bind a `WebSocketServer` for joiner connections, one line for each.
 */
export async function startLanHostServer(opts: LanHostServerOptions): Promise<LanHostServerHandle> {
  const host = opts.host ?? '127.0.0.1'
  const wss: WsServer = new WebSocketServer({
    host,
    port: opts.port,
  })

  await new Promise<void>((resolve, reject) => {
    wss.once('listening', resolve)
    wss.once('error', reject)
  })

  // Resolve the actually-bound port — when the caller passed 0, the
  // OS picked one; advertise that real value through the handle so
  // the Avahi TXT record + the joiner can find us. `wss.address()`
  // returns `string` for AF_UNIX sockets (we never use those) so
  // narrow to the AddressInfo shape before reading `.port`.
  const boundAddress = wss.address()
  const boundPort = boundAddress && typeof boundAddress !== 'string' ? boundAddress.port : opts.port

  wss.on('connection', (ws: WebSocket, request: { url?: string; socket?: { remoteAddress?: string } }) => {
    if (opts.pass !== undefined && request.url !== `/${opts.pass}`) {
      ws.close(WRONG_PASS_CODE, 'wrong-code')
      return
    }
    opts.onPeerConnected(wrapWebSocket(ws), request.socket?.remoteAddress)
  })

  return {
    address: { host, port: boundPort },
    async close() {
      await new Promise<void>((resolve) => wss.close(() => resolve()))
    },
  }
}

/**
 * Open a `WebSocket` to a discovered host and wrap it as a
 * `SignallingTransport`. Rejects with the underlying WS error on
 * handshake failure or with a {@link CollabTimeoutError} if the
 * upgrade hasn't completed within `timeoutMs` (default
 * {@link LAN_CONNECT_TIMEOUT_MS}). Caller decides whether to retry /
 * surface to UI.
 *
 * The timeout matters: pre-2026-05-30 the joiner had no deadline and
 * would sit indefinitely if the WS upgrade silently stalled mid-
 * handshake (kernel-level TCP weirdness, kernel firewall accepting
 * SYN but dropping data, …). Symptom was "joiner connects but nothing
 * happens." Post-fix the joiner surfaces a typed timeout the welcome
 * view can toast.
 */
export async function connectLanJoinerTransport(
  hostAddress: string,
  port: number,
  timeoutMs: number = LAN_CONNECT_TIMEOUT_MS,
  pass = '',
): Promise<SignallingTransport> {
  // IPv6 literal addresses must be bracketed inside a URL —
  // `ws://::1:8089/` is ambiguous (port? part of address?), only
  // `ws://[::1]:8089/` parses. Avahi resolves on IPv6 too, so
  // the joiner can receive a `::1` / `fe80::…` address.
  const target = hostAddress.includes(':') && !hostAddress.startsWith('[') ? `[${hostAddress}]` : hostAddress
  const url = `ws://${target}:${port}/`
  log.info(`joiner connecting to ${url}`)
  // Not in the log: it opens the door.
  const ws = new WebSocket(`${url}${pass}`)
  const handshake = new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      ws.off('open', onOpen)
      reject(err)
    }
    const onOpen = () => {
      ws.off('error', onError)
      resolve()
    }
    ws.once('open', onOpen)
    ws.once('error', onError)
  })
  try {
    await withTimeout('LAN signalling connect', timeoutMs, handshake, url)
  } catch (err) {
    log.warn(`joiner connect failed for ${url}`, err)
    // If the underlying socket is still pending when we time out,
    // close it so the OS reclaims the FD and the joiner-side state
    // machine doesn't leak a half-open connection.
    if (err instanceof CollabTimeoutError) {
      try {
        ws.close()
      } catch {
        /* already gone */
      }
    }
    throw err
  }
  log.info(`joiner connected to ${url}`)
  return wrapWebSocket(ws)
}

/**
 * Whether the app of a host answers. A computer goes on taking calls for one
 * that hangs, so only the handshake counts. Without the pass the host hangs up
 * by itself, and nobody there hears of a guest who did not come in.
 */
export async function answersKnock(hostAddress: string, port: number, timeoutMs = 2_000): Promise<boolean> {
  try {
    const line = await connectLanJoinerTransport(hostAddress, port, timeoutMs)
    line.close()
    return true
  } catch {
    return false
  }
}
