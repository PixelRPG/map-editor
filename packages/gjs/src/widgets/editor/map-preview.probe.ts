/** The widget half of `map-preview.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { GameProjectResource } from '@pixelrpg/engine'

import { renderOps, wholeMap } from './map-preview.bake.ts'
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

/** Draw the `tiles` of a sheet with 3 columns and 2 rows side by side with `renderer`. */
function draw(tiles: number[], renderer: Gsk.Renderer): Gdk.Texture | null {
  const texture = sheet(3, 2)
  const ops: DrawOp[] = tiles.map((tile, i) => ({
    texture,
    sx: (tile % 3) * TILE,
    sy: Math.floor(tile / 3) * TILE,
    ...{ sw: TILE, sh: TILE, tx: i * TILE, ty: 0, tw: TILE, th: TILE },
  }))
  const region = new Graphene.Rect().init(0, 0, tiles.length * TILE, TILE)
  return renderOps(renderer, ops, { scale: 1, offsetXMapPx: 0, offsetYMapPx: 0, region }, 0, 0, null)
}

/** Draw with the renderer of a computer without a graphics card. */
function withCairo(paint: (renderer: Gsk.Renderer) => Gdk.Texture | null): Gdk.Texture | null {
  const renderer = new Gsk.CairoRenderer()
  renderer.realize_for_display(Gdk.Display.get_default() as Gdk.Display)
  const texture = paint(renderer)
  renderer.unrealize()
  return texture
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
  const picture = withCairo((renderer) => renderOps(renderer, ops, placement, width, height, null))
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
    render_texture: (node: Gsk.RenderNode) => {
      walk(node)
      return null
    },
  }
  draw(tiles, renderer as unknown as Gsk.Renderer)
  return widths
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
