import type { PlayerRecord } from '../format/save-record.ts'

/** So many of an item out of one player's bag. */
export interface HandedOver {
  readonly playerId: string
  readonly qty: number
}

/**
 * Out of whose bags `qty` of an item go when a list takes it: the starter's
 * first, then those of the others in the order of their `seats`, then of whoever has
 * stopped playing. A question counts all bags together, so what it found has to
 * be found again here. What nobody has is asked of the starter, whose bag stops at none. Pure.
 */
export function handOver(
  players: Readonly<Record<string, Pick<PlayerRecord, 'bag'>>>,
  seats: readonly string[],
  { starter, itemId, qty }: { readonly starter: string; readonly itemId: string; readonly qty: number },
): readonly HandedOver[] {
  let left = qty
  const parts = [...new Set([starter, ...seats, ...Object.keys(players)])].map((playerId): HandedOver => {
    const taken = Math.max(0, Math.min(left, players[playerId]?.bag[itemId] ?? 0))
    left -= taken
    return { playerId, qty: taken }
  })
  return parts
    .map((part) => (part.playerId === starter ? { ...part, qty: part.qty + left } : part))
    .filter((part) => part.qty !== 0)
}
