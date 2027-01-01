import { context2d } from './canvas-2d.ts'
import { pixelsOf, type SheetPixels } from './sheet-pixels.ts'
import { Color, type ExcaliburGraphicsContext, type Scene, Sprite, vec, type Tile, type TileMap } from 'excalibur'
import { BakedChunksComponent, type ChunkSlot, type LiveTile } from '../components/baked-chunks.component.ts'
import {
  chunkRangeOfRect,
  boxDownscale,
  deviceScale,
  liveTileOverlap,
  LOD_LEVELS,
  lodLevelForScale,
  maxLodLevel,
  tileRangeOfChunk,
} from './tile-chunks.ts'
import { mapLeft, mapTop } from './map-bounds.ts'
import { MovingSprite } from './moving-sprite.ts'

/**
 * Baking a tile plane into per-chunk textures.
 *
 * A stock `TileMap` submits one image per graphic per visible tile every
 * frame — ~14,000 on the large bench map, ~98,000 zoomed out
 * (`docs/design/excalibur-1.md`). Here each 16×16-tile chunk is drawn
 * ONCE into a canvas, and a frame costs one quad per visible chunk.
 *
 * What cannot be baked is drawn live: a picture that moves, or any graphic
 * that is not a plain tile-sized sprite (taller than a cell, flipped,
 * tinted, offset) — baking those would clip them at the chunk border or
 * freeze them. What lies over one in its cell is live as well, so the order
 * of the layers is kept, and what lies below it is baked: of a meadow only
 * the flowers are drawn in each frame, not the grass.
 *
 * Invalidation is a dirty set on {@link BakedChunksComponent}, filled by
 * the graphics rebuild paths. Dirty chunks are re-baked on the draw that
 * first sees them, nearest the view centre first, within a time budget per
 * frame (at least one chunk). A chunk that has never been baked shows a flat
 * placeholder colour (average of its tile centres) until its turn comes, so
 * the map never has a hole and never falls back to per-tile drawing.
 *
 * Levels of detail: below zoom 1 the plane is drawn from chunks baked at
 * 1/2 or 1/4 resolution ({@link lodLevelForScale}). They are composed
 * directly at that size from a box-filtered copy of the tile sheet, so a
 * coarse bake touches 4–16× fewer pixels than a full one, and a map that
 * is only ever viewed zoomed out never allocates a full-resolution
 * texture. While the wanted level of a chunk is not baked yet, whichever
 * other level is baked stands in (scaled by the GPU) before the flat
 * placeholder does. A level unused for {@link EVICT_AFTER_MS} is dropped.
 */

/** A level nobody drew for this long gives its textures back. */
const EVICT_AFTER_MS = 15_000

interface TileMapInternals {
  _token: number
  _engine?: {
    screen: {
      getWorldBounds(): { left: number; top: number; right: number; bottom: number }
      resolution: { width: number }
      pixelRatio: number
    }
  }
}

/** The tile of a cell; an empty cell of a map that makes its tiles on request gets none for being looked at. */
function tileAt(map: TileMap & { tileIfMade?(x: number, y: number): Tile | undefined }, x: number, y: number) {
  return map.tileIfMade ? map.tileIfMade(x, y) : map.getTile(x, y)
}

function isBakeable(
  graphic: unknown,
  tile: Tile,
  index: number,
  tileWidth: number,
  tileHeight: number,
): graphic is Sprite {
  if (!(graphic instanceof Sprite)) return false
  if (!graphic.image.isLoaded) return false
  if (graphic.tint || graphic.rotation !== 0 || graphic.flipHorizontal || graphic.flipVertical) return false
  if (graphic.opacity !== 1) return false
  if (graphic.scale.x !== 1 || graphic.scale.y !== 1) return false
  if (graphic.width !== tileWidth || graphic.height !== tileHeight) return false
  const offset = tile.getGraphicsOffsets()[index]
  return !offset || (offset.x === 0 && offset.y === 0)
}

/** The first picture of a cell that cannot be baked at `level`, or how many it has where all can. */
function firstLive(map: TileMap, tile: Tile, level: number): number {
  const graphics = tile.getGraphics()
  let g = 0
  while (g < graphics.length) {
    const graphic = graphics[g]
    // From afar nothing moves: nobody would see it, and there are thousands of cells.
    if (level === 0 && graphic instanceof MovingSprite && graphic.canMove) break
    if (!isBakeable(graphic, tile, g, map.tileWidth, map.tileHeight)) break
    g++
  }
  return g
}

/** Whether something in a cell is drawn live; such cells never leave a hole. */
function isLiveCell(map: TileMap, tx: number, ty: number, level: number): boolean {
  const tile = tileAt(map, tx, ty)
  return tile !== undefined && tile !== null && firstLive(map, tile, level) < tile.getGraphics().length
}

/** What is seen of the map, in its own pixels. */
interface Sight {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

function drawTileLive(
  map: TileMap,
  { tile, from }: LiveTile,
  ctx: ExcaliburGraphicsContext,
  elapsed: number,
  overlap: number,
  level: number,
  sight: Sight,
): void {
  const graphics = tile.getGraphics()
  const offsets = tile.getGraphicsOffsets()
  const token = (map as unknown as TileMapInternals)._token
  // Grow only the edges that border a baked or empty cell (see
  // `liveTileOverlap`). Two live neighbours share an exact edge, and a
  // translucent pair would blend twice in a grown strip.
  const left = overlap !== 0 && !isLiveCell(map, tile.x - 1, tile.y, level) ? overlap : 0
  const right = overlap !== 0 && !isLiveCell(map, tile.x + 1, tile.y, level) ? overlap : 0
  const top = overlap !== 0 && !isLiveCell(map, tile.x, tile.y - 1, level) ? overlap : 0
  const bottom = overlap !== 0 && !isLiveCell(map, tile.x, tile.y + 1, level) ? overlap : 0
  const grow = left !== 0 || right !== 0 || top !== 0 || bottom !== 0
  for (let i = from; i < graphics.length; i++) {
    const graphic = graphics[i]
    if (!graphic) continue
    const offset = offsets[i]
    if ('tick' in graphic) (graphic as unknown as { tick(e: number, t: number): void }).tick(elapsed, token)
    const offsetY = map.renderFromTopOfGraphic ? 0 : graphic.height - map.tileHeight
    const x = tile.x * map.tileWidth + offset.x
    const y = tile.y * map.tileHeight - offsetY + offset.y
    // A chunk reaches far beyond the edge of a small screen.
    if (x > sight.right || y > sight.bottom || x + graphic.width < sight.left || y + graphic.height < sight.top)
      continue
    if (!grow) {
      graphic.draw(ctx, x, y)
      continue
    }
    const w = graphic.width
    const h = graphic.height
    ctx.save()
    ctx.translate(x - left, y - top)
    ctx.scale((w + left + right) / w, (h + top + bottom) / h)
    ctx.translate(-x, -y)
    graphic.draw(ctx, x, y)
    ctx.restore()
  }
}

/** Average colour of a chunk, from one pixel per tile centre: cheap enough to run for every chunk. */
function placeholderOf(map: TileMap, baked: BakedChunksComponent, chunkX: number, chunkY: number): Color | null {
  const range = tileRangeOfChunk(baked.grid, chunkX, chunkY, baked.scratchTiles)
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (let ty = range.y0; ty < range.y1; ty++) {
    for (let tx = range.x0; tx < range.x1; tx++) {
      const graphics = tileAt(map, tx, ty)?.getGraphics()
      if (!graphics) continue
      for (let i = graphics.length - 1; i >= 0; i--) {
        const sprite = graphics[i]
        if (!(sprite instanceof Sprite) || !sprite.image.isLoaded) continue
        const src = pixelsOf(sprite.image.image as unknown as CanvasImageSource & { width: number; height: number })
        if (!src) continue
        const v = sprite.sourceView
        const at = ((v.y + (v.height >> 1)) * src.width + v.x + (v.width >> 1)) * 4
        if (src.data.data[at + 3] < 128) continue
        r += src.data.data[at]
        g += src.data.data[at + 1]
        b += src.data.data[at + 2]
        n++
        break
      }
    }
  }
  return n === 0 ? null : Color.fromRGB(Math.round(r / n), Math.round(g / n), Math.round(b / n))
}

const downscaledTiles: WeakMap<SheetPixels, Map<number, SheetPixels>>[] = Array.from(
  { length: LOD_LEVELS },
  () => new WeakMap(),
)

/**
 * One tile of a sheet, box-filtered down by `2^level`, built once per tile
 * and level. The block starts at the tile's OWN pixel origin: filtering the
 * whole sheet first and then picking `view / 2` puts every odd-origin tile
 * (a sheet with 1 px spacing has them) across the spacing gutter, which
 * leaves a half-transparent column that shows as a light seam between tiles.
 */
function downscaledTile(
  sheet: SheetPixels,
  level: number,
  x: number,
  y: number,
  size: number,
  rows: number,
): SheetPixels {
  let tiles = downscaledTiles[level].get(sheet)
  if (!tiles) {
    tiles = new Map()
    downscaledTiles[level].set(sheet, tiles)
  }
  const key = y * sheet.width + x
  const cached = tiles.get(key)
  if (cached) return cached
  const f = 1 << level
  const width = size >> level
  const height = rows >> level
  const out = new ImageData(width, height)
  boxDownscale(sheet.data.data, sheet.width, x, y, width, height, f, out.data)
  const result = {
    width,
    data: out,
    words: new Uint32Array(out.data.buffer, out.data.byteOffset, out.data.length >> 2),
  }
  tiles.set(key, result)
  return result
}

/**
 * Source-over one tile-sized block into the chunk buffer. Little-endian
 * RGBA words keep alpha in the top byte: opaque and empty pixels (almost
 * all of them) are one word copy or skip; only soft edges blend per byte.
 */
function blit(
  src: SheetPixels,
  sx: number,
  sy: number,
  w: number,
  h: number,
  dst32: Uint32Array,
  dst8: Uint8ClampedArray,
  dstStride: number,
  dx: number,
  dy: number,
): void {
  const s32 = src.words
  const s8 = src.data.data
  for (let y = 0; y < h; y++) {
    let si = (sy + y) * src.width + sx
    let di = (dy + y) * dstStride + dx
    for (let x = 0; x < w; x++, si++, di++) {
      const word = s32[si]
      const a = word >>> 24
      if (a === 0) continue
      if (a === 255 || dst32[di] >>> 24 === 0) {
        dst32[di] = word
        continue
      }
      const sb = si << 2
      const db = di << 2
      const da = dst8[db + 3]
      const outA = a + (da * (255 - a)) / 255
      dst8[db] = (s8[sb] * a + (dst8[db] * da * (255 - a)) / 255) / outA
      dst8[db + 1] = (s8[sb + 1] * a + (dst8[db + 1] * da * (255 - a)) / 255) / outA
      dst8[db + 2] = (s8[sb + 2] * a + (dst8[db + 2] * da * (255 - a)) / 255) / outA
      dst8[db + 3] = outA
    }
  }
}

const scratch: (ImageData | null)[] = Array.from({ length: LOD_LEVELS }, () => null)
/** One reusable, zeroed pixel buffer per level and chunk size: no allocation per bake. */
function scratchBuffer(
  ctx: CanvasRenderingContext2D | null,
  level: number,
  width: number,
  height: number,
): ImageData | null {
  const have = scratch[level]
  if (!have || have.width !== width || have.height !== height)
    scratch[level] = ctx?.createImageData(width, height) ?? null
  else have.data.fill(0)
  return scratch[level]
}

/**
 * Compose one chunk's static tiles into its slot at `level` (`1/2^level`
 * resolution); collects the tiles that must stay live.
 */
function bakeChunk(map: TileMap, baked: BakedChunksComponent, level: number, chunkX: number, chunkY: number): void {
  const grid = baked.grid
  const index = chunkY * grid.chunkColumns + chunkX
  const range = tileRangeOfChunk(grid, chunkX, chunkY, baked.scratchTiles)
  const tw = map.tileWidth
  const th = map.tileHeight
  const bw = tw >> level
  const bh = th >> level
  const width = (range.x1 - range.x0) * bw
  const height = (range.y1 - range.y0) * bh

  let slot = baked.slots[level][index]
  if (!slot) {
    slot = { canvas: null, live: [], width, height, placeholder: null }
    baked.slots[level][index] = slot
  }
  slot.live.length = 0
  slot.width = width
  slot.height = height

  const canvas = slot.canvas ?? (document.createElement('canvas') as HTMLCanvasElement)
  canvas.width = width
  canvas.height = height
  const ctx2d = context2d(canvas)
  let buffer: ImageData | null = null
  let dst32: Uint32Array | null = null
  for (let ty = range.y0; ty < range.y1; ty++) {
    for (let tx = range.x0; tx < range.x1; tx++) {
      const tile = tileAt(map, tx, ty)
      if (!tile) continue
      const graphics = tile.getGraphics()
      if (graphics.length === 0) continue
      const from = firstLive(map, tile, level)
      if (from < graphics.length) slot.live.push({ tile, from })
      for (let g = 0; g < from; g++) {
        const sprite = graphics[g] as Sprite
        const full = pixelsOf(sprite.image.image as unknown as CanvasImageSource & { width: number; height: number })
        if (!full) continue
        const view = sprite.sourceView
        const src = level === 0 ? full : downscaledTile(full, level, view.x, view.y, tw, th)
        if (!buffer) {
          buffer = scratchBuffer(ctx2d, level, width, height)
          if (!buffer) continue
          dst32 = new Uint32Array(buffer.data.buffer, buffer.data.byteOffset, buffer.data.length >> 2)
        }
        blit(
          src,
          level === 0 ? view.x : 0,
          level === 0 ? view.y : 0,
          bw,
          bh,
          dst32 as Uint32Array,
          buffer.data,
          width,
          (tx - range.x0) * bw,
          (ty - range.y0) * bh,
        )
      }
    }
  }
  if (buffer && ctx2d) {
    ctx2d.putImageData(buffer, 0, 0)
    // Unfiltered at every level: bilinear sampling blends the transparent
    // cells left by live tiles into their neighbours, and the faint seam
    // that leaves shows the background around every animated tile. The
    // coarse levels are box-filtered at bake time already. The texture
    // loader re-uploads a canvas only when told its pixels changed.
    canvas.setAttribute('filtering', 'Pixel')
    canvas.setAttribute('forceUpload', 'true')
    slot.canvas = canvas
  } else {
    slot.canvas = null
  }
  slot.placeholder = null
  baked.dirty[level].delete(index)
}

/**
 * The slot to show for a chunk: the wanted level when it has pixels, else
 * the nearest other level that does (stale or not — it is replaced within
 * a frame or two), else the wanted level's placeholder slot.
 */
function slotToShow(baked: BakedChunksComponent, level: number, index: number): ChunkSlot | undefined {
  const wanted = baked.slots[level][index]
  if (!wanted || wanted.canvas || !baked.dirty[level].has(index)) return wanted
  for (let d = 1; d < LOD_LEVELS; d++) {
    for (let side = -1; side <= 1; side += 2) {
      const other = level + d * side
      if (other < 0 || other >= LOD_LEVELS) continue
      const slot = baked.slots[other][index]
      if (slot?.canvas) return slot
    }
  }
  return wanted
}

/** Level of the slot `shown` drawn for `level`, found without storing it on the slot. */
function levelOf(baked: BakedChunksComponent, shown: ChunkSlot, level: number, index: number): number {
  if (baked.slots[level][index] === shown) return level
  for (let l = 0; l < LOD_LEVELS; l++) if (baked.slots[l][index] === shown) return l
  return level
}

/** Bake this frame's dirty visible chunks of `level`, nearest the view centre first. */
function bakePending(
  map: TileMap,
  baked: BakedChunksComponent,
  level: number,
  view: { x0: number; y0: number; x1: number; y1: number },
  centreX: number,
  centreY: number,
): void {
  const grid = baked.grid
  const dirty = baked.dirty[level]
  if (dirty.size === 0) return
  const chunkW = grid.chunkTiles * map.tileWidth
  const chunkH = grid.chunkTiles * map.tileHeight
  const left = mapLeft(grid) * map.tileWidth
  const top = mapTop(grid) * map.tileHeight
  const pending = baked.scratchPending
  pending.length = 0
  for (let cy = view.y0; cy < view.y1; cy++) {
    for (let cx = view.x0; cx < view.x1; cx++) {
      const index = cy * grid.chunkColumns + cx
      if (!dirty.has(index)) continue
      const dx = left + (cx + 0.5) * chunkW - centreX
      const dy = top + (cy + 0.5) * chunkH - centreY
      baked.scratchDistance[index] = dx * dx + dy * dy
      pending.push(index)
    }
  }
  if (pending.length === 0) return
  pending.sort((a, b) => baked.scratchDistance[a] - baked.scratchDistance[b])
  const started = performance.now()
  for (let i = 0; i < pending.length; i++) {
    const index = pending[i]
    const cx = index % grid.chunkColumns
    const cy = Math.floor(index / grid.chunkColumns)
    if (i > 0 && performance.now() - started > baked.budgetMs) {
      // Out of time: a never-baked chunk gets its flat colour instead.
      const slot = baked.slots[level][index]
      if (!slot || (!slot.canvas && !slot.placeholder)) {
        const range = tileRangeOfChunk(grid, cx, cy, baked.scratchTiles)
        const fresh: ChunkSlot = slot ?? {
          canvas: null,
          live: [],
          width: ((range.x1 - range.x0) * map.tileWidth) >> level,
          height: ((range.y1 - range.y0) * map.tileHeight) >> level,
          placeholder: null,
        }
        fresh.placeholder = placeholderOf(map, baked, cx, cy)
        baked.slots[level][index] = fresh
      }
      continue
    }
    bakeChunk(map, baked, level, cx, cy)
  }
}

/** The baked replacement for `TileMap.draw`'s tile loop. */
export function drawBakedChunks(
  map: TileMap,
  baked: BakedChunksComponent,
  ctx: ExcaliburGraphicsContext,
  elapsed: number,
): void {
  const engine = (map as unknown as TileMapInternals)._engine
  if (!engine) return
  const bounds = engine.screen.getWorldBounds()
  const grid = baked.grid
  const view = chunkRangeOfRect(
    grid,
    map.tileWidth,
    map.tileHeight,
    bounds.left - map.pos.x,
    bounds.top - map.pos.y,
    bounds.right - map.pos.x,
    bounds.bottom - map.pos.y,
    baked.scratchChunks,
  )
  const chunkW = grid.chunkTiles * map.tileWidth
  const chunkH = grid.chunkTiles * map.tileHeight
  const mapX = mapLeft(grid) * map.tileWidth
  const mapY = mapTop(grid) * map.tileHeight

  // Screen pixels per world pixel, i.e. the camera zoom.
  const worldWidth = bounds.right - bounds.left
  const scale = worldWidth > 0 ? engine.screen.resolution.width / worldWidth : 1
  const level = lodLevelForScale(scale, maxLodLevel(map.tileWidth, map.tileHeight))
  const overlap = liveTileOverlap(deviceScale(engine.screen.resolution.width, engine.screen.pixelRatio, worldWidth))
  const now = performance.now()
  baked.lastUsed[level] = now

  bakePending(
    map,
    baked,
    level,
    view,
    (bounds.left + bounds.right) / 2 - map.pos.x,
    (bounds.top + bounds.bottom) / 2 - map.pos.y,
  )

  const sight = {
    left: bounds.left - map.pos.x,
    top: bounds.top - map.pos.y,
    right: bounds.right - map.pos.x,
    bottom: bounds.bottom - map.pos.y,
  }
  baked.liveInSight.length = 0
  baked.isUnfinished = false
  for (let cy = view.y0; cy < view.y1; cy++) {
    for (let cx = view.x0; cx < view.x1; cx++) {
      const index = cy * grid.chunkColumns + cx
      const slot = slotToShow(baked, level, index)
      if (!slot) continue
      const shown = levelOf(baked, slot, level, index)
      if (shown !== level) baked.lastUsed[shown] = now
      const worldW = slot.width << shown
      const worldH = slot.height << shown
      const x = mapX + cx * chunkW
      const y = mapY + cy * chunkH
      if (!slot.canvas && slot.placeholder) {
        ctx.drawRectangle(vec(x, y), worldW, worldH, slot.placeholder)
        baked.isUnfinished = true
      }
      if (slot.canvas) ctx.drawImage(slot.canvas, 0, 0, slot.width, slot.height, x, y, worldW, worldH)
      if (slot.live.length > 0) baked.liveInSight.push(slot)
      for (let i = 0; i < slot.live.length; i++) {
        drawTileLive(map, slot.live[i], ctx, elapsed, overlap, level, sight)
      }
    }
  }

  for (let l = 0; l < LOD_LEVELS; l++) {
    if (l !== level && baked.hasLevel(l) && now - baked.lastUsed[l] > EVICT_AFTER_MS) baked.evictLevel(l)
  }
}

/** Whether the last frame showed the tiles in sight themselves, and no flat colour in their place. */
export function isMapDrawn(scene: Scene): boolean {
  const planes = scene.world.entities.flatMap((entity) => entity.get(BakedChunksComponent) ?? [])
  return planes.length > 0 && planes.every(({ isUnfinished }) => !isUnfinished)
}
