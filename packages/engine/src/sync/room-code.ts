/** 32 signs, so a random byte gives each of them equally often. Without 0/o and 1/l, which look alike. */
const SIGNS = 'abcdefghijkmnpqrstuvwxyz23456789'
const LENGTH = 8

/**
 * A fresh code for a room, short enough to be read out: one of 2^40 (about
 * 1.1 × 10¹²). The code lets people in, so the next one must not follow from
 * the last: not `Math.random`.
 */
export function generateRoomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(LENGTH))
  return Array.from(bytes, (byte) => SIGNS[byte % SIGNS.length]).join('')
}
