/**
 * What travels between the relay and the host of a room. A guest has a line of
 * its own and speaks plain signalling messages. The host has one line for all
 * of them, so there each message says whose it is, by a number the relay gives.
 */

/** Seats for guests in one room at the relay. More than play together, so that one too many can be told so. */
export const RELAY_SEATS = 8

/** Relay → host. */
export type RelayWord =
  | { guest: number; event: 'came' | 'gone' }
  /** A signalling message of that guest, passed on unread. */
  | { guest: number; message: unknown }

/** Host → relay. */
export type HostWord =
  | { guest: number; message: unknown }
  /** Hang up on that guest, with this code. */
  | { guest: number; close: number }
  /** The room is still used, though nobody says anything: all are connected. */
  | { type: 'here' }

/** Often enough for a room that is cleared away after five quiet minutes. */
export const STILL_HERE_MS = 2 * 60 * 1000

/** Read what the relay says to a host; `null` for anything else. */
export function readRelayWord(text: string): RelayWord | null {
  const word = readObject(text)
  if (!word || !isGuest(word.guest)) return null
  const { guest, event, message } = word
  if (event === 'came' || event === 'gone') return { guest, event }
  return message && typeof message === 'object' ? { guest, message } : null
}

/** Read what a host says to the relay; `null` for anything else. */
export function readHostWord(text: string): HostWord | null {
  const word = readObject(text)
  if (word?.type === 'here') return { type: 'here' }
  if (!word || !isGuest(word.guest)) return null
  const { guest, close, message } = word
  if (typeof close === 'number') return { guest, close }
  return message && typeof message === 'object' ? { guest, message } : null
}

const isGuest = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

function readObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}
