/** The widget half of `map-detail.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gdk from '@girs/gdk-4.0'
import GdkPixbuf from '@girs/gdkpixbuf-2.0'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource, MapData } from '@pixelrpg/engine'

import { bakes } from './bakes.ts'
import { MapDetail } from './map-detail.ts'
import { SheetSprites } from './map-pieces.sheet.ts'
import type { MapRect } from './map-preview.geometry.ts'
import { MapPreview } from './map-preview.ts'
import { PieceStore } from './piece-store.ts'
import { pumpUntil } from './pixel-probe.ts'

export { hasDisplay } from './pixel-probe.ts'

const TILE = 16
/** Of the widget behind the map: none of it may be seen. */
const PINK = '#ff00ff'

const colourOf = (sprite: number) => ((255 << 24) | (60 << 16) | ((40 + sprite * 30) << 8) | (sprite * 7)) >>> 0

function sheet(count = 4): SheetSprites {
  const width = count * TILE
  const pixels = new Uint32Array(width * TILE).map((_pixel, i) => colourOf(Math.floor((i % width) / TILE)))
  const places = Array.from({ length: count }, (_, n) => ({ x: n * TILE, y: 0, width: TILE, height: TILE }))
  return new SheetSprites({ pixels, stride: width, width, height: TILE }, places)
}

let maps = 0

/** 1024 × 1024 game pixels: 4 × 4 pieces in its own size, 2 × 2 at half of it, one for all. */
function makeMap(): MapData {
  const sprites = Array.from({ length: 64 * 64 }, (_, i) => {
    const [x, y] = [i % 64, Math.floor(i / 64)]
    return { x, y, spriteId: (x + y) % 3, spriteSetId: 's' }
  })
  const layers = [{ id: 'ground', name: 'Ground', visible: true, sprites }]
  const size = { columns: 64, rows: 64, tileWidth: TILE, tileHeight: TILE }
  // One of its own for each test: the pieces of an earlier one are still there.
  return { id: `probe-${++maps}`, ...size, layers, spriteSets: [{ id: 's' }] } as unknown as MapData
}

type ShowsMap = { _showMap(map: MapData, sheets: Map<string, SheetSprites>): void }

/** `previews` pictures of one map in a window, and the names of the pieces that are made meanwhile. */
function withPictures<T>(
  map: MapData,
  edge: number,
  run: (stage: { previews: MapPreview[]; made: string[]; show(): void; settle(): void }) => T,
  count = 1,
): T {
  const real = PieceStore.prototype.set
  const made: string[] = []
  PieceStore.prototype.set = function (key, value, bytes) {
    made.push(key.split(':').slice(1, 4).join(':'))
    real.call(this, key, value, bytes)
  }
  const room = new Gtk.Fixed()
  const previews = Array.from({ length: count }, () => {
    const preview = new MapPreview()
    preview.accentColor = PINK
    preview.set_size_request(edge, edge)
    room.put(preview, 0, 0)
    return preview
  })
  const window = new Gtk.Window({ child: room, defaultWidth: edge, defaultHeight: edge })
  window.present()
  const sheets = new Map([['s', sheet()]])
  const show = () => {
    for (const preview of previews) (preview as unknown as ShowsMap)._showMap(map, sheets)
  }
  let frames = 0
  const settle = () => {
    pumpUntil(() => previews.every((preview) => preview.get_mapped() && preview.get_width() > 0), 'the window')
    // What is to be made is known once it was drawn.
    frames = 0
    for (const preview of previews) preview.queue_draw()
    pumpUntil(() => frames > 1 && bakes.isIdle, 'the pictures')
  }
  const tick = previews[0].add_tick_callback(() => {
    frames++
    return true
  })
  try {
    show()
    settle()
    return run({ previews, made, show, settle })
  } finally {
    previews[0].remove_tick_callback(tick)
    window.destroy()
    PieceStore.prototype.set = real
  }
}

/** What `paint` draws on a square of `edge` px, as on a computer without a graphics card. */
function pixelsOfDrawing(edge: number, paint: (snapshot: Gtk.Snapshot) => void): Uint32Array {
  const snapshot = new Gtk.Snapshot()
  paint(snapshot)
  const node = snapshot.to_node() as Gsk.RenderNode
  const renderer = new Gsk.CairoRenderer()
  renderer.realize_for_display(Gdk.Display.get_default() as Gdk.Display)
  const texture = renderer.render_texture(node, new Graphene.Rect().init(0, 0, edge, edge))
  renderer.unrealize()
  const downloader = Gdk.TextureDownloader.new(texture)
  downloader.set_format(Gdk.MemoryFormat.R8G8B8A8)
  const [bytes] = downloader.download_bytes()
  const data = bytes.toArray()
  return new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2)
}

const pink = 0xffff00ff
const drawnBy = (preview: MapPreview, edge: number) =>
  pixelsOfDrawing(edge, (snapshot) => preview.vfunc_snapshot(snapshot))

type Tile = { spriteId: number }

/** The pieces made for a map at half its size, for a stroke in its upper left, for Undo, and for a map in a window that shows its lower right in full size. */
export function piecesMade(): { opened: string[]; stroke: string[]; undo: string[]; closeUp: string[] } {
  const map = makeMap()
  return withPictures(map, 512, ({ previews, made, show, settle }) => {
    const take = () => made.splice(0).sort()
    const opened = take()
    const tile = map.layers[0].sprites?.[65] as Tile
    const before = tile.spriteId
    tile.spriteId = 3
    show()
    settle()
    const stroke = take()
    tile.spriteId = before
    show()
    settle()
    const undo = take()
    previews[0].setSeen({ x: 0.8, y: 0.8, w: 0.2, h: 0.2 })
    previews[0].set_size_request(1024, 1024)
    pumpUntil(() => previews[0].get_width() === 1024, 'the larger picture')
    settle()
    return { opened, stroke, undo, closeUp: take() }
  })
}

/** How many pieces are made for so many pictures of one map side by side. */
export function piecesForAll(count: number): number {
  return withPictures(makeMap(), 512, ({ made }) => made.length, count)
}

/** The pixels that show what is behind the map or another colour than its tiles, while it comes nearer and after a stroke, in every state on the way. */
export function holesOnTheWay(): { states: number; holes: number; sharp: boolean; shownBefore: boolean } {
  const map = makeMap()
  return withPictures(map, 256, ({ previews: [preview], show }) => {
    let states = 0
    let holes = 0
    const count = () => {
      states++
      holes += drawnBy(preview, 1024).filter((pixel) => pixel === pink || pixel === 0).length
    }
    const stepThrough = () => {
      count()
      while (!bakes.isIdle) {
        bakes.run(() => true)
        if (states % 7 === 0) count()
        else states++
      }
      count()
    }
    preview.allocate(1024, 1024, -1, null)
    stepThrough()
    const wanted = (x: number, y: number) =>
      colourOf((map.layers[0].sprites?.[(y >> 4) * 64 + (x >> 4)] as Tile).spriteId)
    const isSharp = () => drawnBy(preview, 1024).every((pixel, i) => pixel === wanted(i % 1024, Math.floor(i / 1024)))
    const wasSharp = isSharp()
    const tile = map.layers[0].sprites?.[0] as Tile
    const old = colourOf(tile.spriteId)
    tile.spriteId = 3
    show()
    // The new one is not there yet, and what was there is as sharp as before.
    const shownBefore = drawnBy(preview, 1024)[0] === old
    stepThrough()
    return { states, holes, sharp: wasSharp && isSharp(), shownBefore }
  })
}

/** The lightest and the darkest green of a map in one colour, drawn over black where a screen has 1.25 pixels per unit and the map begins between two of them. */
export function linesBetweenPieces(): [number, number] {
  const map = makeMap()
  for (const tile of map.layers[0].sprites ?? []) (tile as Tile).spriteId = 2
  const detail = new MapDetail(() => {})
  detail.setShown(true)
  detail.setMap(map, new Map([['s', sheet()]]), null)
  const dest: MapRect = { x: 0, y: 0, w: 800, h: 800 }
  detail.draw(new Gtk.Snapshot(), dest, 1.25)
  bakes.run(() => false)
  const edge = 900
  const pixels = pixelsOfDrawing(edge, (snapshot) => {
    snapshot.append_color(new Gdk.RGBA({ alpha: 1 }), new Graphene.Rect().init(0, 0, edge, edge))
    snapshot.translate(new Graphene.Point({ x: 0.4, y: 0.4 }))
    snapshot.scale(1.25, 1.25)
    detail.draw(snapshot, dest, 1.25)
  })
  detail.setShown(false)
  const greens = [...pixels.keys()]
    .filter((i) => i % edge > 2 && Math.floor(i / edge) > 2)
    .map((i) => (pixels[i] >>> 8) & 255)
  return [Math.min(...minMax(greens)), Math.max(...minMax(greens))]
}

/** How many of the pixels of a map in its own size differ on a screen with two pixels per unit. */
export function wrongOnADenseScreen(): number {
  const map = makeMap()
  // Single pixels in turn: the least blur shows.
  const chess = (x: number, y: number) => ((x + y) % 2 ? 0xffffffff : 0xff000000)
  const pixels = new Uint32Array(TILE * TILE).map((_pixel, i) => chess(i % TILE, Math.floor(i / TILE)))
  const size = { width: TILE, height: TILE }
  const sprites = new SheetSprites({ pixels, stride: TILE, ...size }, [{ x: 0, y: 0, ...size }])
  for (const tile of map.layers[0].sprites ?? []) (tile as Tile).spriteId = 0
  const detail = new MapDetail(() => {})
  detail.setShown(true)
  detail.setMap(map, new Map([['s', sprites]]), null)
  const dest: MapRect = { x: 0, y: 0, w: 512, h: 512 }
  detail.draw(new Gtk.Snapshot(), dest, 2)
  bakes.run(() => false)
  const drawn = pixelsOfDrawing(1024, (snapshot) => {
    snapshot.scale(2, 2)
    detail.draw(snapshot, dest, 2)
  })
  detail.setShown(false)
  return drawn.filter((pixel, i) => pixel !== chess(i % 1024, Math.floor(i / 1024))).length
}

const minMax = (all: number[]) => all.reduce(([low, high], one) => [Math.min(low, one), Math.max(high, one)], [255, 0])

/** Whether anything is made for a picture that is not on the screen. */
export function madeUnseen(): boolean {
  const preview = new MapPreview()
  ;(preview as unknown as ShowsMap)._showMap(makeMap(), new Map([['s', sheet()]]))
  return !bakes.isIdle
}

/** The colour of a tile while its sheet is deleted, and when it is back. */
export async function withItsSheetBack(): Promise<number[]> {
  const bytes = new Uint8Array(new Uint32Array(TILE * TILE).fill(colourOf(1)).buffer)
  const pixbuf = GdkPixbuf.Pixbuf.new_from_bytes(
    new GLib.Bytes(bytes),
    GdkPixbuf.Colorspace.RGB,
    true,
    8,
    TILE,
    TILE,
    TILE * 4,
  )
  const picture = { data: { _pixbuf: pixbuf } }
  const data = { image: { id: 'i', path: '' }, rows: 1, columns: 1, spriteWidth: TILE, spriteHeight: TILE, sprites: [] }
  const set = { data, path: '', getImageSource: () => picture }
  const sets = new Map<string, object>()
  const resource = { getSpriteSet: async (id: string) => sets.get(id) ?? null } as unknown as GameProjectResource
  const map = makeMap()
  Object.assign(map, { columns: 1, rows: 1 })
  const preview = new MapPreview()
  preview.accentColor = PINK
  const window = new Gtk.Window({ child: preview, defaultWidth: TILE, defaultHeight: TILE })
  window.present()
  pumpUntil(() => preview.get_mapped() && preview.get_width() > 0, 'the window')
  const colours: number[] = []
  for (const isThere of [false, true]) {
    if (isThere) sets.set('s', set)
    await preview.setFromMap(resource, map)
    pumpUntil(() => bakes.isIdle, 'the picture')
    preview.allocate(TILE, TILE, -1, null)
    colours.push(drawnBy(preview, TILE)[TILE * 8 + 8])
  }
  window.destroy()
  return colours
}

export { colourOf, pink }
