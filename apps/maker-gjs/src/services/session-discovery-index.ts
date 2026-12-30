import type { DiscoveredService, LanDiscoveryEvent } from './lan-discovery-parse.ts'
import { roomKey } from './session-advertisement.ts'

/**
 * Discovered LAN services keyed by the room id the host advertises, a hidden
 * game by the key of it (`txt.find`). Lets `joinByRoomId` shortcut to the LAN path when
 * the same room is reachable on this network, skipping the relay (which
 * currently points at a placeholder `signalling.pixelrpg.example` and
 * would fail with `Gio.ResolverError`).
 */
export type DiscoveredByRoom = Map<string, DiscoveredService>

/** What the network says of one game. */
type ServiceEvent = Exclude<LanDiscoveryEvent, { kind: 'looking' }>

/** What the caller should re-emit after folding a discovery event in. */
export type DiscoveryOutcome =
  | { kind: 'discovered'; service: DiscoveredService }
  | { kind: 'gone'; serviceName: string }
  /** There for whoever has the code; nothing to show to anybody. */
  | { kind: 'hidden' }

/**
 * Fold one Avahi event into the room index and report what to emit.
 *
 * The asymmetry is the load-bearing part: a `resolved` event carries the
 * room id directly, but `gone` carries only a service NAME, so every
 * room entry pointing at that service has to be walked out. Missing that
 * eviction leaves a stale room → a paste-link join dials a host that has
 * left, instead of falling back to the relay.
 */
export function applyDiscoveryEvent(index: DiscoveredByRoom, event: ServiceEvent): DiscoveryOutcome {
  if (event.kind === 'resolved') {
    const { room, find } = event.service.txt
    if (find) {
      index.set(hiddenAs(find), event.service)
      return { kind: 'hidden' }
    }
    if (room) index.set(room, event.service)
    return { kind: 'discovered', service: event.service }
  }
  for (const [room, service] of index) {
    if (service.name === event.serviceName) index.delete(room)
  }
  return { kind: 'gone', serviceName: event.serviceName }
}

/** The game a code belongs to, listed or hidden, or `null` when none answered so far. */
export function findRoom(index: DiscoveredByRoom, roomId: string): DiscoveredService | null {
  return index.get(roomId) ?? index.get(hiddenAs(roomKey(roomId))) ?? null
}

/** No code has a colon, so nobody can offer a hidden game under somebody's code. */
function hiddenAs(key: string): string {
  return `hidden:${key}`
}

/** Whether somebody plays this game right now, instead of building it. */
export const isPlayed = ({ txt }: DiscoveredService): boolean => txt.kind === 'play'
