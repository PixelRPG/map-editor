import { createHash, randomBytes } from 'node:crypto'
import type { RoomEvent } from './room-manager.ts'

/** How much of the relay's traffic reaches stdout. */
export type LogLevel = 'quiet' | 'info' | 'debug'

/** Print one room event, unless the level filters it out. */
export function logEvent(event: RoomEvent, level: LogLevel): void {
  if (level === 'quiet') return
  if (event.kind === 'message' && level !== 'debug') return
  console.log(`[signalling] ${formatEvent(event)}`)
}

const SALT = randomBytes(16).toString('hex')

/** The same room has the same name within one run. Its code lets people in, so no log has it. */
export function roomLabel(roomId: string): string {
  return `#${createHash('sha256').update(`${SALT}${roomId}`).digest('hex').slice(0, 8)}`
}

/** One-line rendering of a room event. */
export function formatEvent(event: RoomEvent): string {
  const room = roomLabel(event.roomId)
  switch (event.kind) {
    case 'joined':
      return `joined ${room} as ${event.role}`
    case 'left':
      return `left ${room} (${event.role}, ${event.reason})`
    case 'message':
      return `${room}: ${event.from} → ${event.to} (${event.type})`
    case 'rejected':
      return `rejected ${room}/${event.role}: ${event.reason}`
    case 'reaped':
      return `reaped ${room} (${event.reason})`
  }
}
