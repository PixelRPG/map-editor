import type { ChangedPixel, Place, Size } from '@pixelrpg/drawing'
import type { AwarenessManager, AwarenessPeerState } from '@pixelrpg/engine'
import type { FriendAtPicture, FriendsSource } from '@pixelrpg/gjs'

import type { PicturePlace, PiecePlace } from './picture-edits.ts'
import { StrokeListener, StrokeTeller, type TileHere } from './stroke-frames.ts'

/** How often we say again where we are: a word may be lost on the way, and somebody may have come since. */
const SAY_AGAIN_MS = 2_000
/** Who said nothing for so long is gone: their goodbye was lost. */
const GONE_MS = 3 * SAY_AGAIN_MS + 500
/** The name of a friend whose pen stands still is not in the way any longer than this. */
const RESTING_MS = 3_000
const LOOK_MS = 500
/** Longer than the pause between two words about a pen that moves. */
const LAST_WORD_MS = 40
/** So often a stroke under way is told of. */
const STROKE_MS = 100

/** What is asked of those who build with us. */
export type People = Pick<
  AwarenessManager,
  'sendCursor' | 'sendStroke' | 'flushCursor' | 'hideCursor' | 'getPeers' | 'on'
>

export interface FriendsAtPictureHost {
  /** Who builds with us now; `null` alone. */
  people(): People | null
  /** How large the tiles of this sheet are. */
  tileOf(spriteSetId: string): Size | null
  /** Tells whenever something was drawn on this sheet, until the answer is called. */
  onDrawn?(spriteSetId: string, drawn: () => void): () => void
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

/** Where a pen of ours is. */
interface Own {
  readonly at: number
  readonly step: string | null
  readonly place: Place | null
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
 * and an app that knows nothing of it sees a pointer on no map it has. On a step
 * of a picture that moves the step is named behind the tile.
 */
export function friendsAtPicture(
  { people, tileOf, onDrawn, now = Date.now }: FriendsAtPictureHost,
  places: readonly (PicturePlace | PiecePlace)[],
): FriendsSource {
  const tiles = tilesOf(places)
  const heard = new Map<string, Heard>()
  let own: Own = { at: 0, step: null, place: null }
  let lastWord: ReturnType<typeof setTimeout> | null = null
  let line: People | null = null
  let stopHearing: (() => void)[] = []
  let saidAt = 0
  let shown = ''
  let drawings: readonly unknown[] = []
  const teller = new StrokeTeller()
  const strokes = new StrokeListener()
  let telling: ReturnType<typeof setInterval> | null = null

  const here = (said: string): TileHere | null => {
    const { place, step } = spotIn(said)
    const tile = tiles.get(place)
    const size = tile ? tileOf(places[tile.at].spriteSetId) : null
    return tile && size
      ? { at: tile.at, step, left: tile.column * size.width, top: tile.row * size.height, size }
      : null
  }
  const ownKey = (spriteId: number) => keyOf(places[own.at].spriteSetId, spriteId, own.step)

  /** The tile a pixel of the picture `own.at` lies in. */
  const tileAt = ([x, y, colour]: ChangedPixel) => {
    const { spriteSetId } = places[own.at]
    const size = tileOf(spriteSetId)
    if (!size) return null
    const { ids, columns } = idsOf(places[own.at])
    const id = ids[Math.floor(y / size.height) * columns + Math.floor(x / size.width)]
    return id === undefined ? null : { place: ownKey(id), cell: [x % size.width, y % size.height, colour] as const }
  }

  const stopTelling = () => {
    if (telling) clearInterval(telling)
    telling = null
  }
  const tellStroke = () => {
    // For nobody there is nothing to say.
    const stroke = line && (!teller.isDrawing || friends().length > 0) ? teller.next(tileAt, now()) : null
    if (stroke) line?.sendStroke(stroke)
    if (teller.isQuiet) stopTelling()
  }

  const say = () => {
    if (!line) return
    saidAt = now()
    const { spriteSetId } = places[own.at]
    const { ids, columns } = idsOf(places[own.at])
    const size = tileOf(spriteSetId)
    const { place } = own
    if (!place || !size) {
      line.sendCursor({ sceneId: ownKey(ids[0]), x: -1, y: -1 })
    } else {
      const tile = Math.floor(place.row / size.height) * columns + Math.floor(place.column / size.width)
      const [x, y] = [place.column % size.width, place.row % size.height]
      line.sendCursor({ sceneId: ownKey(ids[tile] ?? ids[0]), x, y })
    }
    // The line leaves out words that come too fast, but the last one is where the pen stays.
    lastWord ??= setTimeout(() => {
      lastWord = null
      line?.flushCursor()
    }, LAST_WORD_MS)
  }

  const hear = ({ peerId, cursor }: AwarenessPeerState) => {
    const was = heard.get(peerId)
    if (!cursor || !tiles.has(spotIn(cursor.sceneId).place)) {
      heard.delete(peerId)
      strokes.forget(peerId)
      return
    }
    if (was?.cursor === cursor) return
    const spot = `${cursor.sceneId} ${cursor.x} ${cursor.y}`
    const at = now()
    heard.set(peerId, { cursor, spot, at, movedAt: was?.spot === spot ? was.movedAt : at })
  }

  const drawingOf = (peerId: string, at: number, step: string | null) => {
    const drawing = strokes.of(peerId)
    return { drawing: drawing?.at === at && drawing.step === step ? drawing.cells : null }
  }

  const friends = (): FriendAtPicture[] =>
    (line?.getPeers() ?? []).flatMap((peer) => {
      const last = heard.get(peer.peerId)
      const spot = peer.cursor && spotIn(peer.cursor.sceneId)
      const tile = spot && tiles.get(spot.place)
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
          step: spot.step,
          place: place || null,
          isResting: now() - last.movedAt > RESTING_MS,
          ...drawingOf(peer.peerId, tile.at, spot.step),
        },
      ]
    })

  return {
    come(changed) {
      const show = () => {
        const there = friends()
        // A stroke is another object whenever it grew; written out it would be long.
        const words = JSON.stringify(there.map((friend) => ({ ...friend, drawing: null })))
        const now = there.map(({ drawing }) => drawing)
        if (words === shown && now.every((drawing, at) => drawing === drawings[at])) return
        shown = words
        drawings = now
        changed(there)
      }
      const listen = () => {
        const next = people()
        if (next === line) return
        for (const stop of stopHearing) stop()
        heard.clear()
        strokes.clear()
        line = next
        stopHearing = line
          ? [
              line.on('peer-changed', (peer) => {
                hear(peer)
                show()
              }),
              line.on('peer-stroke', ({ peerId, stroke }) => {
                strokes.take(peerId, stroke, here, now())
                show()
              }),
              line.on('peer-left', ({ peerId }) => {
                heard.delete(peerId)
                strokes.forget(peerId)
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
        strokes.look(now())
        show()
      }
      look()
      const looking = setInterval(look, LOOK_MS)
      const sheets = [...new Set(places.map(({ spriteSetId }) => spriteSetId))]
      const stopDrawn = sheets.map((id) =>
        onDrawn?.(id, () => {
          strokes.pictureChanged()
          show()
        }),
      )
      return () => {
        clearInterval(looking)
        for (const stop of stopDrawn) stop?.()
        // Closed in the middle of a stroke: that one is in the picture, and its last word goes with us.
        teller.lift(true)
        tellStroke()
        stopTelling()
        if (lastWord) clearTimeout(lastWord)
        for (const stop of stopHearing) stop()
        line?.hideCursor()
        line = null
      }
    },
    tell(at, step, place) {
      const isSamePlace = own.place?.row === place?.row && own.place?.column === place?.column
      if (own.at === at && own.step === step && isSamePlace) return
      own = { at, step, place }
      say()
    },
    draw(at, step, cells) {
      if (own.at !== at || own.step !== step) own = { at, step, place: own.place }
      teller.draw(cells, now())
      telling ??= setInterval(tellStroke, STROKE_MS)
    },
    lift(isDone) {
      teller.lift(isDone)
      tellStroke()
    },
  }
}

const keyOf = (spriteSetId: string, spriteId: number, step: string | null = null) =>
  `picture:${spriteSetId}/${spriteId}${step === null ? '' : `#${step}`}`

/** The way back: the tile, and the step of its picture. */
function spotIn(said: string): { readonly place: string; readonly step: string | null } {
  // The name of a sheet may have any sign in it, but behind the last `/` there is only the number of the tile.
  const at = said.indexOf('#', said.lastIndexOf('/'))
  return at < 0 ? { place: said, step: null } : { place: said.slice(0, at), step: said.slice(at + 1) }
}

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
