import type Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource'
import { offTheCard } from '../../utils/off-the-card.ts'
import { SpriteCutter } from './map-preview.cut.ts'
import { type BakeOffset, type DrawOp, type SheetRange, tileTarget } from './map-preview.ops.ts'

/** Where and how a bake paints: scale, map-pixel offset and the target region. */
export interface BakePlacement extends BakeOffset {
  region: Graphene.Rect
}

/**
 * Decode every sprite set a map references into a {@link SheetRange}. Sets
 * that fail to load are skipped with a warning — a preview missing one
 * tileset still beats no preview at all.
 */
export async function collectSheets(
  resource: GameProjectResource,
  spriteSetRefs: { id: string; firstGid: number }[],
): Promise<SheetRange[]> {
  const ranges: SheetRange[] = []
  for (const ref of spriteSetRefs) {
    try {
      const engineSet = await resource.getSpriteSet(ref.id)
      if (!engineSet) continue
      const gdkSet = await GdkSpriteSetResource.fromEngineResource(engineSet)
      if (!gdkSet.spriteSheet) continue
      ranges.push({
        spriteSetId: ref.id,
        start: ref.firstGid,
        end: ref.firstGid + gdkSet.spriteSheet.sprites.length - 1,
        sheet: gdkSet.spriteSheet,
      })
    } catch (error) {
      console.warn(`[MapPreview] Failed to load sprite set ${ref.id}:`, error)
    }
  }
  return ranges
}

/** The region of a whole map: whole pixels, so that its last tiles fill it to the edge. */
export function wholeMap(mapWidth: number, mapHeight: number, scale: number): Graphene.Rect {
  const edge = (length: number) => Math.max(1, Math.round(length * scale))
  return new Graphene.Rect().init(0, 0, edge(mapWidth), edge(mapHeight))
}

/**
 * How long tiles are gathered for one piece, in ms. Drawing them takes about as long again. Twenty thousand
 * tiles at once held an old laptop's window for a third of a second.
 */
const PIECE_MS = 20
/** Tiles between two looks at the clock. */
const TILES_PER_LOOK = 64

function pieceTimer(): () => boolean {
  const end = Date.now() + PIECE_MS
  return () => Date.now() >= end
}

/**
 * Rasterise `ops` into a texture, piece by piece: it yields where the window may have its turn. Each piece is
 * drawn over the picture of the ones before it, pixel on pixel, so the result is the same as in one go.
 * `background`, when given, fills the map first; the widget's accent colour shows outside it.
 */
export function* renderInPieces(
  renderer: Gsk.Renderer,
  ops: readonly DrawOp[],
  placement: BakePlacement,
  mapSize: { width: number; height: number },
  background: Gdk.RGBA | null,
  newTimer: () => () => boolean = pieceTimer,
): Generator<void, Gdk.Texture | null> {
  const { region } = placement
  const cutter = new SpriteCutter()
  let picture: Gdk.Texture | null = null
  let next = 0
  // What is drawn over is let go at once, never by the garbage collector: see `offTheCard`.
  try {
    do {
      if (next > 0) yield
      // Its window was closed meanwhile.
      if (!renderer.is_realized()) return null
      const snapshot = Gtk.Snapshot.new()
      if (picture) snapshot.append_texture(picture, region)
      else if (background) snapshot.append_color(background, mapOnRegion(placement, mapSize))
      const isOver = newTimer()
      do {
        const end = Math.min(next + TILES_PER_LOOK, ops.length)
        appendTiles(snapshot, ops, next, end, placement, cutter)
        next = end
      } while (next < ops.length && !isOver())
      const node = snapshot.to_node()
      if (!node) continue
      const below: Gdk.Texture | null = picture
      try {
        picture = renderer.render_texture(node, region)
      } catch (error) {
        console.warn('[MapPreview] Failed to bake preview texture:', error)
        return null
      }
      below?.run_dispose()
      if (!picture) return null
    } while (next < ops.length)
    const whole = picture && offTheCard(picture)
    picture = null
    return whole
  } finally {
    picture?.run_dispose()
  }
}

function mapOnRegion({ scale, region }: BakePlacement, map: { width: number; height: number }): Graphene.Rect {
  const width = Math.min(region.get_width(), map.width * scale)
  return new Graphene.Rect().init(0, 0, width, Math.min(region.get_height(), map.height * scale))
}

function appendTiles(
  snapshot: Gtk.Snapshot,
  ops: readonly DrawOp[],
  from: number,
  to: number,
  placement: BakePlacement,
  cutter: SpriteCutter,
): void {
  // Reused across the whole loop: one per tile triples the GI overhead of
  // the hottest loop in here.
  const target = new Graphene.Rect()
  for (let i = from; i < to; i++) {
    const op = ops[i]
    const sprite = cutter.cut(op)
    if (!sprite) continue
    const tile = tileTarget(op, placement)
    // A sprite its picture cuts short covers only that part of the tile.
    const w = Math.round((tile.w * sprite.get_width()) / op.sw)
    const h = Math.round((tile.h * sprite.get_height()) / op.sh)
    if (w <= 0 || h <= 0) continue
    target.init(tile.x, tile.y, w, h)
    snapshot.append_scaled_texture(sprite, Gsk.ScalingFilter.NEAREST, target)
  }
}
