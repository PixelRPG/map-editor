import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import type { MapData } from '@pixelrpg/engine'

import { BakeCache } from './bake-cache.ts'
import type { BakeJob } from './bake-queue.ts'
import { bakes } from './bakes.ts'
import { type Piece, PieceDrawing, placeName } from './map-detail.drawing.ts'
import { levelFor, type MapPart, MapPieces, type PieceSlot } from './map-pieces.ts'
import type { Raster, SheetSprites } from './map-pieces.sheet.ts'
import { fingerprintMapData, type MapRect } from './map-preview.geometry.ts'
import { type PieceHolder, PieceStore } from './piece-store.ts'

/** All pieces of all maps together. A window of 2560 × 1440 full of map takes 15 MiB. */
const STORE_BYTES = 48 * 1024 * 1024
/** Maps whose tiles stay gathered for the next picture of them. */
const KNOWN_MAPS = 128

interface Source {
  readonly map: MapData
  readonly sheets: ReadonlyMap<string, SheetSprites>
  readonly ground: Gdk.RGBA | null
}

const store = new PieceStore<Piece>(STORE_BYTES)
const known = new BakeCache<MapPieces>(KNOWN_MAPS)

const ALL: MapRect = { x: 0, y: 0, w: 1, h: 1 }

/**
 * One map as one widget shows it: as fine as the screen and no finer, in pieces that are made when they are seen.
 *
 * The coarsest picture of the whole map comes first and stays. Until a finer piece is ready the best one there is
 * stands in for it, after an edit the one from before, so the map never has a hole. A piece is kept under what is on
 * it (`MapPieces.keyOf`), so an edit makes only those anew that it touched, whoever made it, and Undo makes none.
 */
export class MapDetail implements BakeJob, PieceHolder {
  private pieces: MapPieces | null = null
  /** What is to be shown once its tiles are gathered. */
  private next: Source | null = null
  /** What of the map the window shows, in parts of 1; `null` for nothing. */
  private seen: MapRect | null = ALL
  /** Screen pixels from the left of the map to its right, as last drawn. */
  private drawnWidth = 0
  private isShown = false
  private missing: PieceSlot[] = []
  private needed = new Set<string>()
  /** What was last drawn for each piece, by its place. */
  private drawn = new Map<string, Piece>()

  /** `changed` is called when there is something new to draw. */
  constructor(private readonly changed: () => void) {}

  /** The size of the map that is drawn now, `null` before the first one is. */
  get size(): { width: number; height: number } | null {
    return this.pieces
  }

  /** Show `map` as it is now. The picture from before stays until this one is there. */
  setMap(map: MapData, sheets: ReadonlyMap<string, SheetSprites>, ground: Gdk.RGBA | null): void {
    if (this.pieces?.mapId !== map.id) {
      this.pieces = null
      this.drawn.clear()
    }
    const pieces = known.get(keyOf(map, sheets))
    this.next = pieces ? null : { map, sheets, ground }
    if (pieces) this.take(pieces)
    else if (this.isShown) bakes.add(this)
    this.changed()
  }

  setSeen(seen: MapRect | null): void {
    const before = this.pieces && this.seenSlots(this.pieces)
    this.seen = seen
    const after = this.pieces && this.seenSlots(this.pieces)
    if (
      before?.length !== after?.length ||
      before?.some((slot, i) => placeName(slot) !== placeName((after ?? [])[i]))
    ) {
      this.changed()
    }
  }

  /** The widget came on the screen, or left it: what nobody sees is not made and not held. */
  setShown(isShown: boolean): void {
    this.isShown = isShown
    if (isShown) {
      store.hold(this)
      if (this.next) bakes.add(this)
      return
    }
    store.release(this)
    bakes.remove(this)
    this.drawn.clear()
  }

  needs(key: string): boolean {
    return this.needed.has(key)
  }

  /** What is seen before what is not, and of that the maps that have no picture yet. */
  get rank(): number {
    if (!this.seen) return 2
    return this.next || this.missing[0]?.level === this.pieces?.coarsest ? 0 : 1
  }

  *bake(): Generator<void, void> {
    if (this.next) yield* this.gather(this.next)
    const { pieces } = this
    let slot = this.missing.shift()
    // Another picture of the same map can have made it meanwhile.
    while (pieces && slot && store.has(pieces.keyOf(slot))) slot = this.missing.shift()
    if (pieces && slot) {
      const raster = yield* pieces.paint(slot)
      yield
      store.set(pieces.keyOf(slot), pieceOf(raster), raster.pixels.byteLength)
      this.changed()
    }
    if (this.next || this.missing.length) bakes.add(this)
  }

  private *gather(source: Source): Generator<void, void> {
    const { map, sheets, ground } = source
    const key = keyOf(map, sheets)
    const pieces = yield* MapPieces.of(map, sheets, groundOf(ground))
    // Set anew meanwhile, or edited without that: what was gathered is a mixture.
    if (this.next !== source || keyOf(map, sheets) !== key) return
    known.set(key, pieces)
    this.next = null
    this.take(pieces)
    this.changed()
  }

  private take(pieces: MapPieces): void {
    const now = this.pieces
    if (now && (now.width !== pieces.width || now.height !== pieces.height)) this.drawn.clear()
    this.pieces = pieces
    if (this.isShown) this.look()
  }

  private get level(): number {
    return this.pieces ? levelFor(this.drawnWidth / this.pieces.width, this.pieces.coarsest) : 0
  }

  private seenSlots(pieces: MapPieces): PieceSlot[] {
    if (!this.seen || this.drawnWidth <= 0) return []
    const { x, y, w, h } = this.seen
    const part: MapPart = { x: x * pieces.width, y: y * pieces.height, w: w * pieces.width, h: h * pieces.height }
    return pieces.slotsIn(this.level, part)
  }

  /** Note what is needed and what of it is to be made, the middle of what is seen first. */
  private look(): void {
    const { pieces } = this
    if (!pieces) return
    const whole = pieces.slotsIn(pieces.coarsest, { x: 0, y: 0, w: pieces.width, h: pieces.height })
    const seen = this.level < pieces.coarsest ? this.seenSlots(pieces) : []
    const [middleX, middleY] = [sum(seen, 'column') / seen.length, sum(seen, 'row') / seen.length]
    const farOff = ({ column, row }: PieceSlot) => Math.hypot(column - middleX, row - middleY)
    const all = [...whole, ...seen.sort((a, b) => farOff(a) - farOff(b))]
    this.needed = new Set(all.map((slot) => pieces.keyOf(slot)))
    this.missing = all.filter((slot) => !store.has(pieces.keyOf(slot)))
    if (this.missing.length) bakes.add(this)
  }

  /** Draw what there is of the map into `dest`, with `factor` screen pixels per unit. */
  draw(snapshot: Gtk.Snapshot, dest: MapRect, factor: number): void {
    this.drawnWidth = dest.w * factor
    const { pieces } = this
    if (!pieces) return
    this.look()
    const slots = this.level < pieces.coarsest ? this.seenSlots(pieces) : []
    const coarse = pieces.slotsIn(pieces.coarsest, { x: 0, y: 0, w: pieces.width, h: pieces.height })
    const onScreen = { x: dest.x * factor, y: dest.y * factor, w: dest.w * factor, h: dest.h * factor }
    // As it is now, else as it was before the last edit.
    const drawing = new PieceDrawing(
      snapshot,
      pieces,
      onScreen,
      (slot) => store.get(pieces.keyOf(slot)) ?? this.drawn.get(placeName(slot)),
    )
    // In screen pixels: a scaled texture is first drawn at one pixel per unit, which would blur it.
    snapshot.save()
    snapshot.scale(1 / factor, 1 / factor)
    // Where the screen has no whole pixels, the ground would show as a line between two pieces.
    const isUnderlaid = slots.length > 0 && factor % 1 !== 0 && coarse.every((slot) => drawing.best(slot)?.isOpaque)
    if (!slots.length || isUnderlaid) for (const slot of coarse) drawing.piece(slot)
    for (const slot of slots) drawing.piece(slot)
    snapshot.restore()
    this.drawn = drawing.used
  }
}

const sum = (slots: readonly PieceSlot[], along: 'column' | 'row') => slots.reduce((all, slot) => all + slot[along], 0)

const keyOf = (map: MapData, sheets: ReadonlyMap<string, SheetSprites>) =>
  `${map.id}:${fingerprintMapData(map)}:${[...sheets.values()].map(({ id }) => id)}`

/** A colour as the pixels of a piece have it. */
function groundOf(colour: Gdk.RGBA | null): number {
  if (!colour) return 0
  const { red, green, blue, alpha } = colour
  const [r, g, b, a] = [red * alpha, green * alpha, blue * alpha, alpha].map((part) => Math.round(part * 255))
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
}

function pieceOf({ pixels, width, height, isOpaque }: Raster): Piece {
  const bytes = new GLib.Bytes(new Uint8Array(pixels.buffer))
  const format = Gdk.MemoryFormat.R8G8B8A8_PREMULTIPLIED
  return { texture: Gdk.MemoryTexture.new(width, height, format, bytes, width * 4), isOpaque }
}
