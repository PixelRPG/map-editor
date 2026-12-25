/**
 * What a game nearby says about itself, taken in from the network. Everything
 * in it is other people's words: it is shown as plain text and never trusted.
 */

/**
 * A LAN-published service the maker can join. Shape matches the
 * `_pixelrpg._tcp.local` TXT-record schema documented in
 * `docs/concepts/collaboration-and-multiplayer.md` § 6.
 */
export interface DiscoveredService {
  name: string
  host: string
  address: string
  port: number
  txt: Record<string, string>
}

export type LanDiscoveryEvent =
  | { kind: 'resolved'; service: DiscoveredService }
  | { kind: 'gone'; serviceName: string }
  /** Whether this device can look around at all: without the Avahi daemon it cannot. */
  | { kind: 'looking'; possible: boolean }

/**
 * The arguments of a resolver's `Found` signal, signature `iissssisqaayu`:
 * interface, protocol, name, type, domain, host, address protocol, address,
 * port, TXT, flags. `null` when it does not say where to go.
 */
export function parseFound(args: readonly unknown[]): DiscoveredService | null {
  const [, , name, , , host, , address, port, txt] = args
  if (typeof name !== 'string' || typeof host !== 'string' || typeof address !== 'string') return null
  if (!name || !host || !address) return null
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return { name, host, address, port, txt: parseTxt(Array.isArray(txt) ? txt : []) }
}

/** `key=value` per entry, as bytes. An entry without a key says nothing and is left out. */
function parseTxt(entries: readonly unknown[]): Record<string, string> {
  const result: Record<string, string> = {}
  for (const entry of entries) {
    if (!(entry instanceof Uint8Array)) continue
    const token = new TextDecoder().decode(entry)
    const eq = token.indexOf('=')
    if (eq > 0) result[token.slice(0, eq)] = token.slice(eq + 1)
  }
  return result
}
