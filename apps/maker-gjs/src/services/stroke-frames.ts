import { type ChangedPixel, type PackedChange, packedChange, type Size, unpackedChange } from '@pixelrpg/drawing'
import type { AwarenessStroke } from '@pixelrpg/engine'

/** No message is longer than this, which is two packets of the line: room for a box around a picture of 64 pixels. */
export const MOST_LETTERS = 2_000
/** The whole stroke again, for whoever missed a part of it or came since. */
const WHOLE_MS = 1_000
/** Who said nothing for so long while they drew has gone, or their last word was lost. */
const SILENT_MS = 2_500
/** The stroke itself goes another way, and may come a little later than the word that it is done. */
const DONE_MS = 1_000
/** How often we say that the hand went up: one word may be lost. */
const LAST_WORDS = 3

/** The pixels of a stroke by their number in the picture. A new map for each stroke. */
export type Cells = ReadonlyMap<number, ChangedPixel>

/** Which tile of which sheet a pixel lies in, and where in the tile. */
export type TileOf = (cell: ChangedPixel) => { readonly place: string; readonly cell: ChangedPixel } | null

/** Our own stroke while the hand is down, cut into messages: {@link next} gives what is to be said now. */
export class StrokeTeller {
  private id = 0
  private seq = 0
  private cells: Cells | null = null
  /** What the others know of it. */
  private sent = new Map<number, string | null>()
  private wholeAt = 0
  private isSaid = false
  private lastWords = 0
  private end: 'done' | 'gone' = 'gone'

  /** The hand is down. */
  get isDrawing(): boolean {
    return this.cells !== null
  }

  get isQuiet(): boolean {
    return !this.cells && this.lastWords === 0
  }

  /** The stroke as it is now. */
  draw(cells: Cells, now: number): void {
    if (!this.cells) {
      // The next page somebody opens begins above the one before.
      this.id = Math.max(this.id + 1, now)
      this.seq = 0
      this.sent.clear()
      this.isSaid = false
      this.lastWords = 0
    }
    this.cells = cells
  }

  /** The hand went up, and the stroke is in the picture or nowhere. */
  lift(isDone: boolean): void {
    if (!this.cells) return
    this.cells = null
    this.end = isDone ? 'done' : 'gone'
    // Too quick to be told of: it comes as a whole.
    this.lastWords = this.isSaid ? LAST_WORDS : 0
  }

  next(tileOf: TileOf, now: number): AwarenessStroke | null {
    if (!this.cells) {
      if (this.lastWords === 0) return null
      this.lastWords--
      return this.say(this.end, [])
    }
    const isTaken = [...this.sent.keys()].some((at) => !this.cells?.has(at))
    if (!this.isSaid || isTaken || now - this.wholeAt >= WHOLE_MS) return this.whole(this.cells, tileOf, now)
    const fresh = [...this.cells].filter(([at, [, , colour]]) => this.sent.get(at) !== colour)
    return fresh.length > 0 ? this.more(fresh, tileOf) : null
  }

  private whole(cells: Cells, tileOf: TileOf, now: number): AwarenessStroke | null {
    const isGrowing = [...this.sent.keys()].every((at) => cells.has(at))
    const tiles = packed([...cells.values()], tileOf)
    this.wholeAt = now
    if (JSON.stringify(tiles).length <= MOST_LETTERS) {
      this.sent = new Map([...cells].map(([at, [, , colour]]) => [at, colour]))
      return this.say('whole', tiles)
    }
    // A long line of a pencil goes on in parts. A shape is another one each time: a large one comes when it is done.
    if (isGrowing && this.sent.size > 0)
      return this.more(
        [...cells].filter(([at]) => !this.sent.has(at)),
        tileOf,
      )
    this.sent.clear()
    return this.say('whole', [])
  }

  /** As many of them as fit; the others the next time. Nothing if the name of a sheet alone is too long. */
  private more(fresh: (readonly [number, ChangedPixel])[], tileOf: TileOf): AwarenessStroke | null {
    let some = fresh
    let tiles = packed(
      some.map(([, cell]) => cell),
      tileOf,
    )
    while (JSON.stringify(tiles).length > MOST_LETTERS) {
      some = some.slice(0, Math.floor(some.length / 2))
      tiles = packed(
        some.map(([, cell]) => cell),
        tileOf,
      )
    }
    if (some.length === 0) return null
    for (const [at, [, , colour]] of some) this.sent.set(at, colour)
    return this.say('more', tiles)
  }

  private say(state: AwarenessStroke['state'], tiles: AwarenessStroke['tiles']): AwarenessStroke {
    this.isSaid = true
    return { id: this.id, seq: ++this.seq, state, tiles }
  }
}

function packed(cells: readonly ChangedPixel[], tileOf: TileOf): { place: string; pixels: PackedChange }[] {
  const tiles = new Map<string, ChangedPixel[]>()
  for (const one of cells) {
    const tile = tileOf(one)
    if (!tile) continue
    const there = tiles.get(tile.place) ?? []
    there.push(tile.cell)
    tiles.set(tile.place, there)
  }
  return [...tiles].map(([place, all]) => ({ place, pixels: packedChange({ cells: all }) }))
}

/** Where a tile lies on our page. */
export interface TileHere {
  /** Which of the pictures of the page. */
  readonly at: number
  /** Which step of a picture that moves, `null` for the picture itself. */
  readonly step: string | null
  readonly left: number
  readonly top: number
  readonly size: Size
}

interface Heard {
  readonly id: number
  /** The last one that said everything: parts from before it are old. */
  wholeSeq: number
  /** A new one whenever something is in it that was not. */
  drawing: FriendDrawing | null
  isOver: boolean
  isDone: boolean
  heardAt: number
  /** The picture was changed since we heard of the stroke the last time. */
  isPictureNew: boolean
}

export interface FriendDrawing extends Spot {
  readonly cells: readonly ChangedPixel[]
}

/** The strokes of the others while their hands are down. Nothing that comes in can be trusted. */
export class StrokeListener {
  private readonly heard = new Map<string, Heard>()

  of(peerId: string): FriendDrawing | null {
    return this.heard.get(peerId)?.drawing ?? null
  }

  take(
    peerId: string,
    { id, seq, state, tiles }: AwarenessStroke,
    here: (place: string) => TileHere | null,
    now: number,
  ) {
    let one = this.heard.get(peerId)
    // Words may overtake each other on this line.
    if (one && (id < one.id || (id === one.id && one.isOver))) return
    if (!one || one.id !== id) {
      one = { id, wholeSeq: 0, drawing: null, isOver: false, isDone: false, heardAt: now, isPictureNew: false }
      this.heard.set(peerId, one)
    }
    one.heardAt = now
    if (state === 'done' || state === 'gone') {
      one.isOver = true
      one.isDone = state === 'done'
      if (!one.isDone || one.isPictureNew) one.drawing = null
      return
    }
    if (seq < one.wholeSeq) return
    one.isPictureNew = false
    const read = readTiles(tiles, here)
    if (state === 'whole') {
      one.wholeSeq = seq
      one.drawing = read
    } else if (read) {
      const before = one.drawing && isSameSpot(one.drawing, read) ? one.drawing.cells : []
      one.drawing = { ...read, cells: together(before, read.cells) }
    }
  }

  /** What was drawn is in the picture now, and takes the place of what was shown early. */
  pictureChanged(): void {
    for (const one of this.heard.values()) {
      one.isPictureNew = true
      if (one.isDone) one.drawing = null
    }
  }

  /** What nobody speaks of any more goes. */
  look(now: number): void {
    for (const one of this.heard.values()) {
      if (now - one.heardAt > (one.isOver ? DONE_MS : SILENT_MS)) one.drawing = null
    }
  }

  forget(peerId: string): void {
    const one = this.heard.get(peerId)
    if (one) one.drawing = null
  }

  clear(): void {
    this.heard.clear()
  }
}

function readTiles(tiles: AwarenessStroke['tiles'], here: (place: string) => TileHere | null): FriendDrawing | null {
  let first: TileHere | null = null
  const cells: ChangedPixel[] = []
  const seen = new Set<string>()
  for (const { place, pixels } of tiles) {
    const tile = here(place)
    if (!tile || (first && !isSameSpot(first, tile))) continue
    // Each tile once, or a short message could hold any number of pixels.
    const corner = `${tile.left} ${tile.top}`
    if (seen.has(corner)) continue
    seen.add(corner)
    const change = unpackedChange(pixels, { left: 0, top: 0, ...tile.size })
    if (!change) continue
    first ??= tile
    for (const [x, y, colour] of change.cells) cells.push([x + tile.left, y + tile.top, colour])
  }
  return first && { at: first.at, step: first.step, cells }
}

type Spot = Pick<TileHere, 'at' | 'step'>

const isSameSpot = (one: Spot, other: Spot): boolean => one.at === other.at && one.step === other.step

/** Where both have a pixel, the later one counts. A stroke that goes over itself does not grow without end. */
function together(before: readonly ChangedPixel[], then: readonly ChangedPixel[]): readonly ChangedPixel[] {
  const cells = new Map<string, ChangedPixel>()
  for (const cell of [...before, ...then]) cells.set(`${cell[0]} ${cell[1]}`, cell)
  return [...cells.values()]
}
