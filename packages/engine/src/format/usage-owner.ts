import type { ObjectPlacement } from '../types/data/ObjectPlacement.ts'

/**
 * Whose data a usage was found in. Ids are unique per kind only, so a
 * reader has to know the kind before it looks up a name or offers a link.
 */
export interface UsageOwner {
  /**
   * `thing`: an entity definition; `item`: what an item does when used;
   * `routine`: a routine's list; `task`: when a task shows or is done;
   * `map`: what is painted on a map or chosen for all of it; `area`: a zone of one;
   * `game`: what is said of the whole game.
   */
  readonly kind: 'thing' | 'item' | 'routine' | 'task' | 'map' | 'area' | 'game'
  readonly id: string
}

/** The definition behind a placement: its library entry, else its inline one, else the placement itself. */
export function placementOwner(placement: Pick<ObjectPlacement, 'id' | 'defId' | 'inline'>): UsageOwner {
  return { kind: 'thing', id: placement.defId ?? placement.inline?.id ?? placement.id }
}
