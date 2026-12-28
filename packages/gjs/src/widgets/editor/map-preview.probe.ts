/** The widget half of `map-preview.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { GameProjectResource, type MapData } from '@pixelrpg/engine'

import { offTheCard } from '../../utils/off-the-card.ts'
import { type BakePlacement, renderInPieces, wholeMap } from './map-preview.bake.ts'
import { keepPicture, keptPicture } from './map-preview.disk.ts'
import { fitBakeScale } from './map-preview.geometry.ts'
import type { DrawOp } from './map-preview.ops.ts'
import { MapPreview } from './map-preview.ts'

export { hasDisplay } from './pixel-probe.ts'

const TILE = 2

/** A sheet of `columns` × `rows` tiles, tile n painted all over in the grey `(n + 1) * 10`. */
function sheet(columns: number, rows: number): Gdk.Texture {
  const width = columns * TILE
  const pixels = new Uint8Array(width * rows * TILE * 4)
  for (let i = 0; i < pixels.length / 4; i++) {
    const tile = Math.floor(Math.floor(i / width) / TILE) * columns + Math.floor((i % width) / TILE)
    pixels.set([(tile + 1) * 10, (tile + 1) * 10, (tile + 1) * 10, 255], i * 4)
  }
  const bytes = new GLib.Bytes(pixels)
  return Gdk.MemoryTexture.new(width, rows * TILE, Gdk.MemoryFormat.R8G8B8A8, bytes, width * 4)
}

/** Draw all of `ops`: a look at the clock every 64 tiles, and it is `isOver` or not. Also says in how many pieces. */
function drawAll(
  renderer: Gsk.Renderer,
  ops: DrawOp[],
  placement: BakePlacement,
  isOver = false,
): { picture: Gdk.Texture | null; pieces: number } {
  const work = renderInPieces(renderer, ops, placement, { width: 0, height: 0 }, null, () => () => isOver)
  for (let pieces = 1; ; pieces++) {
    const { done, value } = work.next()
    if (done) return { picture: value ?? null, pieces }
  }
}

/** Draw the `tiles` of a sheet with 3 columns and 2 rows side by side with `renderer`. */
function draw(tiles: number[], renderer: Gsk.Renderer, isOver = false): Gdk.Texture | null {
  const texture = sheet(3, 2)
  const ops: DrawOp[] = tiles.map((tile, i) => ({
    texture,
    sx: (tile % 3) * TILE,
    sy: Math.floor(tile / 3) * TILE,
    ...{ sw: TILE, sh: TILE, tx: i * TILE, ty: 0, tw: TILE, th: TILE },
  }))
  const region = new Graphene.Rect().init(0, 0, tiles.length * TILE, TILE)
  return drawAll(renderer, ops, { scale: 1, offsetXMapPx: 0, offsetYMapPx: 0, region }, isOver).picture
}

/** Draw with the renderer of a computer without a graphics card. */
function withCairo<T>(paint: (renderer: Gsk.Renderer) => T): T {
  const renderer = new Gsk.CairoRenderer()
  renderer.realize_for_display(Gdk.Display.get_default() as Gdk.Display)
  const result = paint(renderer)
  renderer.unrealize()
  return result
}

function readPixels(texture: Gdk.Texture): { pixels: Uint8Array; stride: number } {
  const downloader = Gdk.TextureDownloader.new(texture)
  downloader.set_format(Gdk.MemoryFormat.R8G8B8A8)
  const [bytes, stride] = downloader.download_bytes()
  return { pixels: bytes.toArray(), stride }
}

/** How many pixels one can see through in the picture of a map with a tile of `tile` px everywhere. */
export function pixelsWithHoles(columns: number, rows: number, tile: number): number {
  const texture = sheet(1, 1)
  const ops: DrawOp[] = Array.from({ length: columns * rows }, (_, i) => ({
    texture,
    ...{ sx: 0, sy: 0, sw: TILE, sh: TILE, tw: tile, th: tile },
    tx: (i % columns) * tile,
    ty: Math.floor(i / columns) * tile,
  }))
  const [width, height] = [columns * tile, rows * tile]
  const scale = fitBakeScale(width, height, 512)
  const region = wholeMap(width, height, scale)
  const placement = { scale, offsetXMapPx: 0, offsetYMapPx: 0, region }
  const picture = withCairo((renderer) => drawAll(renderer, ops, placement).picture)
  if (!picture) return -1
  const { pixels, stride } = readPixels(picture)
  let holes = 0
  for (let y = 0; y < picture.get_height(); y++) {
    for (let x = 0; x < picture.get_width(); x++) if (pixels[y * stride + x * 4 + 3] !== 255) holes++
  }
  return holes
}

/** The grey and the alpha in the middle of each drawn tile, drawn as on a computer without a graphics card. */
export function drawnTiles(tiles: number[]): [number, number][] {
  const texture = withCairo((renderer) => draw(tiles, renderer))
  if (!texture) return []
  const { pixels, stride } = readPixels(texture)
  return tiles.map((_tile, i) => {
    const at = stride + (i * TILE + 1) * 4
    return [pixels[at], pixels[at + 3]]
  })
}

/** The width of every picture handed to the renderer, one per tile. */
export function drawnFrom(tiles: number[]): number[] {
  const widths: number[] = []
  const walk = (node: Gsk.RenderNode): void => {
    if (node instanceof Gsk.TextureScaleNode) widths.push(node.get_texture().get_width())
    else if (node instanceof Gsk.ContainerNode) for (let i = 0; i < node.get_n_children(); i++) walk(node.get_child(i))
    else if (node instanceof Gsk.ClipNode || node instanceof Gsk.TransformNode) walk(node.get_child())
  }
  const renderer = {
    is_realized: () => true,
    render_texture: (node: Gsk.RenderNode) => {
      walk(node)
      return null
    },
  }
  draw(tiles, renderer as unknown as Gsk.Renderer)
  return widths
}

/** A map of half see-through tiles in three layers, drawn at once and in pieces: how many, and how many bytes differ. */
export function drawnInPieces(): { pieces: number; different: number } {
  const pixels = new Uint8Array(4 * 4 * 4).map((_byte, i) => (i % 4 === 3 ? 90 + i : (i * 37) % 90))
  const format = Gdk.MemoryFormat.R8G8B8A8_PREMULTIPLIED
  const texture = Gdk.MemoryTexture.new(4, 4, format, new GLib.Bytes(pixels), 16)
  const ops: DrawOp[] = Array.from({ length: 3 * 400 }, (_, i) => ({
    texture,
    ...{ sx: i % 3, sy: i % 2, sw: TILE, sh: TILE, tw: 16, th: 16 },
    tx: (i % 20) * 16,
    ty: Math.floor((i % 400) / 20) * 16,
  }))
  const placement = { scale: 0.7, offsetXMapPx: 0, offsetYMapPx: 0, region: wholeMap(320, 320, 0.7) }
  const [atOnce, inPieces] = withCairo((renderer) =>
    [false, true].map((isOver) => drawAll(renderer, ops, placement, isOver)),
  )
  if (!atOnce.picture || !inPieces.picture) return { pieces: 0, different: -1 }
  const [a, b] = [atOnce.picture, inPieces.picture].map((picture) => readPixels(picture).pixels)
  return { pieces: inPieces.pieces, different: a.filter((byte, i) => byte !== b[i]).length }
}

/** What becomes of each picture a map is drawn over: whether it was let go, piece by piece, and whether the last one was. */
export function letGo(): boolean[] {
  const gone: boolean[] = []
  withCairo((cairo) => {
    const renderer = {
      is_realized: () => true,
      render_texture: (node: Gsk.RenderNode, region: Graphene.Rect) => {
        const texture = cairo.render_texture(node, region)
        const index = gone.push(false) - 1
        const dispose = texture.run_dispose.bind(texture)
        texture.run_dispose = () => {
          gone[index] = true
          dispose()
        }
        return texture
      },
    }
    draw(
      Array.from({ length: 200 }, () => 4),
      renderer as unknown as Gsk.Renderer,
      true,
    )
  })
  return gone
}

/** A picture that was on the graphics card and the one that is kept: whether that is another one, looks the same, and the first is gone. */
export function keptOffTheCard(): { isCopy: boolean; isSame: boolean; isGone: boolean } {
  const drawn = sheet(3, 2)
  const before = readPixels(drawn).pixels
  let isGone = false
  drawn.run_dispose = () => {
    isGone = true
  }
  const kept = offTheCard(drawn, true)
  const after = readPixels(kept).pixels
  return { isCopy: kept !== drawn, isSame: before.every((byte, i) => byte === after[i]), isGone }
}

interface Baking {
  _setSource(map: MapData, ranges: never[]): void
  _runBake(): Generator<void, void>
  _baked: Gdk.Texture | null
}

/** The size of the picture of a map that was edited while it was drawn: after that work, and after the next. */
export function editedWhileDrawn(): (number[] | null)[] {
  const map = (columns: number) =>
    ({ id: 'm', columns, rows: 1, tileWidth: 8, tileHeight: 8, layers: [], backgroundColor: '#ff0000' }) as unknown
  const preview = new MapPreview()
  const window = new Gtk.Window({ child: preview })
  window.present()
  const baking = preview as unknown as Baking
  const size = () => (baking._baked ? [baking._baked.get_width(), baking._baked.get_height()] : null)
  baking._setSource(map(3) as MapData, [])
  const first = baking._runBake()
  first.next()
  baking._setSource(map(5) as MapData, [])
  for (const _piece of first);
  const afterFirst = size()
  for (const _piece of baking._runBake());
  const sizes = [afterFirst, size()]
  window.destroy()
  return sizes
}

/** What `MapPreview` still knows after the app was closed: nothing but the disk. */
const known = () => (MapPreview as unknown as { _cache: { map: Map<string, unknown> } })._cache.map

/** How often the game at `path` is read for three pictures of it, one after the other, with the app started anew before each if `isAnew`. */
export async function readsForThree(path: string, isAnew = false): Promise<number> {
  const real = GameProjectResource.prototype.load
  let reads = 0
  GameProjectResource.prototype.load = function (this: GameProjectResource) {
    reads++
    return real.call(this)
  }
  const context = GLib.MainContext.default()
  try {
    for (let i = 0; i < 3; i++) {
      if (isAnew || i === 0) known().clear()
      const preview = new MapPreview()
      const window = new Gtk.Window({ child: preview })
      // For its renderer, which makes the picture; no frame is needed.
      window.present()
      await preview.loadProject(GLib.canonicalize_filename(path, null))
      const until = GLib.get_monotonic_time() + 5_000_000
      while (known().size === 0 && GLib.get_monotonic_time() < until) if (!context.iteration(false)) GLib.usleep(5000)
      window.destroy()
    }
  } finally {
    GameProjectResource.prototype.load = real
  }
  return reads
}

/** The size of what stands for the game at `path`, read anew and then from the disk, and whether that is its title picture. */
export async function standsFor(path: string): Promise<(number | boolean)[][]> {
  const seen: (number | boolean)[][] = []
  for (let i = 0; i < 2; i++) {
    known().clear()
    const preview = new MapPreview()
    const window = new Gtk.Window({ child: preview })
    window.present()
    await preview.loadProject(GLib.canonicalize_filename(path, null))
    const { _mapWidth, _mapHeight, _isTitle } = preview as unknown as Record<string, number | boolean>
    seen.push([_mapWidth, _mapHeight, _isTitle])
    window.destroy()
  }
  return seen
}

/**
 * A picture twice as wide as high on a card of `width` × `height`: the grey (0 = not drawn on) in the middle of its left,
 * upper, right and lower edge, and how much is drawn outside of the card. Without an accent it has a dark ground.
 */
export function onACard(
  width: number,
  height: number,
  isTitle: boolean,
  hasAccent = true,
): { edges: number[]; outside: number } {
  const preview = new MapPreview()
  Object.assign(preview, { _baked: sheet(2, 1), _mapWidth: 200, _mapHeight: 100, _isTitle: isTitle, _loaded: true })
  if (hasAccent) preview.accentColor = '#000000'
  preview.measure(Gtk.Orientation.HORIZONTAL, -1)
  preview.allocate(width, height, -1, null)
  const snapshot = new Gtk.Snapshot()
  preview.vfunc_snapshot(snapshot)
  const margin = 200
  const region = new Graphene.Rect().init(-margin, -margin, width + 2 * margin, height + 2 * margin)
  const texture = withCairo((renderer) => renderer.render_texture(snapshot.to_node() as Gsk.RenderNode, region))
  const { pixels, stride } = readPixels(texture)
  const at = (x: number, y: number) => (y + margin) * stride + (x + margin) * 4
  const [midX, midY] = [Math.floor(width / 2), Math.floor(height / 2)]
  const edges = [at(1, midY), at(midX - 5, 1), at(width - 2, midY), at(midX - 5, height - 2)].map((i) => pixels[i])
  let outside = 0
  for (let y = -margin; y < height + margin; y++) {
    for (let x = -margin; x < width + margin; x++) {
      if ((x < 0 || y < 0 || x >= width || y >= height) && pixels[at(x, y) + 3] > 0) outside++
    }
  }
  return { edges, outside }
}

/** The pictures kept for more games than there is room for: how many are left, whether the last one is, and its size. */
export function keptOfMany(games: number): { left: number; last: number[] | null } {
  const files = new Map([['map.json', 'a']])
  const path = (i: number) => `/tmp/kept-pictures/${i}/game-project.json`
  for (let i = 0; i < games; i++) keepPicture(path(i), { texture: sheet(3, 2), mapWidth: 48, mapHeight: 32, files })
  const all = Array.from({ length: games }, (_, i) => keptPicture(path(i)))
  const kept = all.filter((one) => one !== null)
  const last = kept.at(-1)
  return {
    left: kept.length,
    last: last ? [last.texture.get_width(), last.texture.get_height(), last.mapWidth, last.files.size] : null,
  }
}

/** Whether a map that was drawn while one of its sheets was deleted is drawn anew once the sheet is back. */
export async function drawnAnewWithItsSheet(): Promise<boolean> {
  const spriteSets = new Map<string, object>()
  const resource = {
    path: '/sheet-comes-back.json',
    spriteSets,
    missingPictures: () => [],
    getSpriteSet: async () => null,
  } as unknown as GameProjectResource
  const map = { id: 'm', columns: 1, rows: 1, tileWidth: 1, tileHeight: 1, layers: [], spriteSets: [{ id: 'trees' }] }
  const keys: (string | null)[] = []
  for (const isThere of [false, true]) {
    if (isThere) spriteSets.set('trees', {})
    const preview = new MapPreview()
    await preview.setFromMap(resource, map as unknown as MapData)
    keys.push((preview as unknown as { _cacheKeyBase: string | null })._cacheKeyBase)
  }
  return keys[0] !== null && keys[0] !== keys[1]
}
