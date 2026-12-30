import { checkLineSupport, type SignallingTransport } from '@pixelrpg/engine'

import { scopedLogger } from './collab-log.ts'
import { LanBrowser, LanPublisher } from './lan-discovery.ts'
import type { LanDiscoveryEvent } from './lan-discovery-parse.ts'
import { answersKnock, connectLanJoinerTransport, startLanHostServer } from './lan-signalling.ts'
import { connectRelaySignalling, defaultRelayUrl } from './relay-signalling.ts'
import { announcer, roomPass } from './session-advertisement.ts'
import type { HostingHandle, HostingOptions, SessionBackend } from './session-service.ts'
import { systemAvahi } from './system-avahi.ts'

const log = scopedLogger('lan-session-backend')

/**
 * Production wiring of the {@link SessionBackend} contract.
 *
 *   - `startBrowsing` / `stopBrowsing` → {@link LanBrowser} over
 *     `_pixelrpg._tcp.local` mDNS.
 *
 *   - `startHosting`:
 *       1. bind a {@link startLanHostServer LAN signalling server} on
 *          an OS-picked port (passing `port: 0` lets the kernel
 *          choose, avoiding "address already in use" when several
 *          maker instances run on the same machine).
 *       2. advertise via Avahi {@link LanPublisher} with the bound
 *          port baked into the TXT record `signalPort=<n>`. Joiners
 *          read that TXT entry to know where to direct-connect.
 *
 *   - `connectLan` → {@link connectLanJoinerTransport}.
 *
 *   - `connectRelay` → {@link connectRelaySignalling} pointing at
 *     {@link defaultRelayUrl} (env-overridable; defaults to the
 *     hosted relay endpoint).
 *
 * Idempotent close — calling `stop*` while not started is a no-op,
 * and `startHosting`'s returned `close` may be invoked multiple
 * times safely.
 */
export class LanSessionBackend implements SessionBackend {
  private browser: LanBrowser | null = null
  /** A hosting handle is open. */
  private hosting = false

  startBrowsing(onEvent: (event: LanDiscoveryEvent) => void): void {
    if (this.browser) return
    this.browser = new LanBrowser(systemAvahi)
    this.browser.start(onEvent)
  }

  stopBrowsing(): void {
    this.browser?.close()
    this.browser = null
  }

  async startHosting(opts: HostingOptions): Promise<HostingHandle> {
    if (this.hosting) {
      throw new Error('LanSessionBackend: already hosting — call close() on the previous handle first')
    }
    this.hosting = true

    const peerCallbacks: Array<(t: SignallingTransport, from?: string) => void> = []

    // Bind on 0.0.0.0 (all interfaces) instead of the previous
    // 127.0.0.1 default. Two same-machine instances over `dbus-run-
    // session` can talk over loopback either way, but Avahi-
    // resolution on a LAN interface (eth0 / wlan0) returns the
    // network IP — connecting to 127.0.0.1 from the joiner failed
    // when the resolution path picked the LAN interface even on the
    // same machine. Binding all-interfaces makes the published
    // port reachable regardless of which interface Avahi resolved
    // on. The privacy cost is real (the WS server is now reachable
    // from the LAN), but Pair-Editing is LAN-only by design.
    let server: Awaited<ReturnType<typeof startLanHostServer>>
    try {
      server = await startLanHostServer({
        port: 0,
        host: '0.0.0.0',
        pass: roomPass(opts.roomId),
        onPeerConnected: (transport, from) => {
          for (const cb of peerCallbacks) cb(transport, from)
        },
      })
    } catch (err) {
      this.hosting = false
      throw err
    }
    // Diagnostic: hand-test users have asked us to surface what
    // port we actually bound on vs what we advertised. Easy to read
    // in `dbus-run-session` two-instance smoke tests.
    log.info(
      `hosting session "${opts.gameName()}" bound on ${server.address.host}:${server.address.port} ` +
        `(Avahi-advertised port: ${server.address.port})`,
    )

    const announced = announcer(opts, server.address.port, () => new LanPublisher(systemAvahi))
    try {
      announced.setVisible(opts.publishLocally ?? true)
    } catch (err) {
      this.hosting = false
      await server.close().catch(() => {})
      throw err
    }

    return {
      port: server.address.port,
      onPeerConnected: (cb) => {
        peerCallbacks.push(cb)
      },
      setVisible: announced.setVisible,
      renamed: announced.renamed,
      close: async () => {
        announced.close()
        this.hosting = false
        await server.close().catch(() => {})
      },
    }
  }

  async connectLan(host: string, port: number, roomId: string): Promise<SignallingTransport> {
    return connectLanJoinerTransport(host, port, undefined, roomPass(roomId))
  }

  isAwake(host: string, port: number): Promise<boolean> {
    return answersKnock(host, port)
  }

  checkSupport(): void {
    checkLineSupport()
  }

  /** Only as a guest: the maker hosts in its own network. */
  async connectRelay(roomId: string): Promise<SignallingTransport> {
    return connectRelaySignalling({ relayUrl: defaultRelayUrl(), roomId })
  }
}
