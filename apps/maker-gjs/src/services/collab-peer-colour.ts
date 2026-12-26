import { PEER_COLOURS } from '@pixelrpg/engine'

/**
 * The colour somebody would like who has not chosen one: their name, or else
 * their peer id, hashed into {@link PEER_COLOURS}. Two people can come to the
 * same one; in a session `sessionColours` keeps them apart.
 */
export function colourForPeer(nameOrId: string): string {
  let hash = 0
  for (let i = 0; i < nameOrId.length; i++) hash = (hash * 31 + nameOrId.charCodeAt(i)) >>> 0
  return PEER_COLOURS[hash % PEER_COLOURS.length]
}
