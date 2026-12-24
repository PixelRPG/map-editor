import { N_ } from '@pixelrpg/engine'

import { PEER_COLOURS } from './collab-peer-colour.ts'

/**
 * The identity a user hands to everyone else in a session: the name on
 * their roster row and the colour of their cursor (REDESIGN.md § 4.8,
 * group *Together*).
 *
 * Without a choice the colour is `colourForPeer(peerId)`, a hash every
 * participant can compute for itself. A *chosen* colour cannot be derived, so it travels on the
 * wire in `AwarenessPeerInfo.color` — which the presence protocol has
 * always carried; nothing used to write anything but the hash into it.
 *
 * gi-free so the coercions are unit-testable: these values come out of
 * GSettings and off the network, and a bogus one must degrade to
 * something renderable rather than paint an invisible cursor.
 */

/** The colours offered in Preferences — the peer palette, in order. */
export const COLLAB_COLOURS = PEER_COLOURS

/** Longest display name we store. Long enough for a real name, short enough for a roster row. */
export const MAX_DISPLAY_NAME = 32

/**
 * Clamp a name to something a roster row can show. Collapses runs of
 * whitespace (a pasted name with a newline in it would otherwise break
 * the row layout) and truncates rather than refusing — a user typing
 * past the limit should not lose the keystroke.
 */
export function coerceDisplayName(raw: string, fallback: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  if (!collapsed) return fallback
  return [...collapsed].slice(0, MAX_DISPLAY_NAME).join('')
}

/**
 * Accept a stored or received colour only if it is one of ours.
 *
 * Deliberately a whitelist and not a `#rrggbb` regex: the palette is
 * what keeps peers distinguishable and the AI's purple unused, and a
 * free-form colour from a peer could be the canvas background. An
 * unknown value falls back to the peerId hash, which is what every
 * build before 8.1 would have shown.
 */
export function coerceCollabColour(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback
  const lower = raw.toLowerCase()
  return (COLLAB_COLOURS as readonly string[]).includes(lower) ? lower : fallback
}

/** Names to start from: friendly, and they say nothing about anybody. */
const NEUTRAL_NAMES = [
  N_('Fox'),
  N_('Owl'),
  N_('Otter'),
  N_('Hedgehog'),
  N_('Squirrel'),
  N_('Rabbit'),
  N_('Badger'),
  N_('Frog'),
] as const

/**
 * The name of somebody who has not chosen one, untranslated. Never the name
 * of the computer's account: it is often the full name of a person, and
 * everybody in the same network could read it.
 */
export function neutralName(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return NEUTRAL_NAMES[hash % NEUTRAL_NAMES.length]
}
