import type { Place, Size } from '@pixelrpg/drawing'
import type { AwarenessManager, AwarenessPeerState } from '@pixelrpg/engine'
import type { FriendAtPicture, FriendsSource } from '@pixelrpg/gjs'

import type { PicturePlace, PiecePlace } from './picture-edits.ts'

/** How often we say again where we are: a word may be lost on the way, and somebody may have come since. */
const SAY_AGAIN_MS = 2_000
/** Who said nothing for so long is gone: their goodbye was lost. */
const GONE_MS = 3 * SAY_AGAIN_MS + 500
/** The name of a friend whose pen stands still is not in the way any longer than this. */
const RESTING_MS = 3_000
const LOOK_MS = 500
/** Longer than the pause between two words about a pen that moves. */
const LAST_WORD_MS = 40

/** What is asked of those who build with us. */
export type People = Pick<AwarenessManager, 'sendCursor' | 'flushCursor' | 'hideCursor' | 'getPeers' | 'on'>

export interface FriendsAtPictureHost {
  /** Who builds with us now; `null` alone. */
  people(): People | null
  /** How large the tiles of this sheet are. */
  tileOf(spriteSetId: string): Size | null
  now?(): number
}

/** What was last heard of somebody. */
interface Heard {
  /** A new object each time they say something. */
  readonly cursor: object
  /** Where they are, in one string. */
  readonly spot: string
  readonly at: number
  readonly movedAt: number
}

interface Tile {
  readonly at: number
  readonly row: number
  readonly column: number
}

/**
 * Who else has one of these pictures open, and where their pen is. It goes the
 * way of the pointer on a map, with a tile of a sheet in the place of the map:
 * so one who has the whole tree open and one who has a single tile of it meet,
 * and an app that knows nothing of it sees a pointer on no map it has.
 */
export function friendsAtPicture(
  { people, tileOf, now = Date.now }: FriendsAtPictureHost,
  places: readonly (PicturePlace | PiecePlace)[],
): FriendsSource {
  const tiles = tilesOf(places)
  const heard = new Map<string, Heard>()
  let own: { readonly at: number; readonly place: Place | null } = { at: 0, place: null }
  let lastWord: ReturnType<typeof setTimeout> | null = null
  let line: People | null = null
  let stopHearing: (() => void)[] = []
  let saidAt = 0
  let shown = ''

  const say = () => {
    if (!line) return
    saidAt = now()
    const { spriteSetId } = places[own.at]
    const { ids, columns } = idsOf(places[own.at])
    const size = tileOf(spriteSetId)
    const { place } = own
    if (!place || !size) {
      line.sendCursor({ sceneId: keyOf(spriteSetId, ids[0]), x: -1, y: -1 })
    } else {
      const tile = Math.floor(place.row / size.height) * columns + Math.floor(place.column / size.width)
      const [x, y] = [place.column % size.width, place.row % size.height]
      line.sendCursor({ sceneId: keyOf(spriteSetId, ids[tile] ?? ids[0]), x, y })
    }
    // The line leaves out words that come too fast, but the last one is where the pen stays.
    lastWord ??= setTimeout(() => {
      lastWord = null
      line?.flushCursor()
    }, LAST_WORD_MS)
  }

  const hear = ({ peerId, cursor }: AwarenessPeerState) => {
    const was = heard.get(peerId)
    if (!cursor || !tiles.has(cursor.sceneId)) {
      heard.delete(peerId)
      return
    }
    if (was?.cursor === cursor) return
    const spot = `${cursor.sceneId} ${cursor.x} ${cursor.y}`
    const at = now()
    heard.set(peerId, { cursor, spot, at, movedAt: was?.spot === spot ? was.movedAt : at })
  }

  const friends = (): FriendAtPicture[] =>
    (line?.getPeers() ?? []).flatMap((peer) => {
      const last = heard.get(peer.peerId)
      const tile = last && peer.cursor && tiles.get(peer.cursor.sceneId)
      if (!last || !tile || !peer.cursor || now() - last.at > GONE_MS) return []
      const size = tileOf(places[tile.at].spriteSetId)
      const { x, y } = peer.cursor
      const place = size &&
        x >= 0 &&
        y >= 0 && { row: tile.row * size.height + Math.floor(y), column: tile.column * size.width + Math.floor(x) }
      const { displayName: name, color: colour } = peer.info
      return [
        {
          id: peer.peerId,
          name,
          colour,
          at: tile.at,
          place: place || null,
          isResting: now() - last.movedAt > RESTING_MS,
        },
      ]
    })

  return {
    come(changed) {
      const show = () => {
        const there = friends()
        const words = JSON.stringify(there)
        if (words === shown) return
        shown = words
        changed(there)
      }
      const listen = () => {
        const next = people()
        if (next === line) return
        for (const stop of stopHearing) stop()
        heard.clear()
        line = next
        stopHearing = line
          ? [
              line.on('peer-changed', (peer) => {
                hear(peer)
                show()
              }),
              line.on('peer-left', ({ peerId }) => {
                heard.delete(peerId)
                show()
              }),
            ]
          : []
        for (const peer of line?.getPeers() ?? []) hear(peer)
        say()
      }
      // Somebody may come into the game, or it may end, while the page is open.
      const look = () => {
        listen()
        if (now() - saidAt >= SAY_AGAIN_MS) say()
        show()
      }
      look()
      const looking = setInterval(look, LOOK_MS)
      return () => {
        clearInterval(looking)
        if (lastWord) clearTimeout(lastWord)
        for (const stop of stopHearing) stop()
        line?.hideCursor()
        line = null
      }
    },
    tell(at, place) {
      if (own.at === at && own.place?.row === place?.row && own.place?.column === place?.column) return
      own = { at, place }
      say()
    },
  }
}

const keyOf = (spriteSetId: string, spriteId: number) => `picture:${spriteSetId}/${spriteId}`

const idsOf = (place: PicturePlace | PiecePlace) =>
  'spriteIds' in place ? { ids: place.spriteIds, columns: place.columns } : { ids: [place.spriteId], columns: 1 }

/** Which picture of the page a tile belongs to, and where it lies in it. */
function tilesOf(places: readonly (PicturePlace | PiecePlace)[]): ReadonlyMap<string, Tile> {
  const tiles = new Map<string, Tile>()
  for (const [at, place] of places.entries()) {
    const { ids, columns } = idsOf(place)
    for (const [i, id] of ids.entries()) {
      const key = keyOf(place.spriteSetId, id)
      if (!tiles.has(key)) tiles.set(key, { at, row: Math.floor(i / columns), column: i % columns })
    }
  }
  return tiles
}
