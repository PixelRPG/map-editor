import type Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource'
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
 * Rasterise `ops` into a texture. `background`, when given, fills the map
 * first; the widget's accent colour shows outside it.
 */
export function renderOps(
  renderer: Gsk.Renderer,
  ops: DrawOp[],
  placement: BakePlacement,
  mapWidth: number,
  mapHeight: number,
  background: Gdk.RGBA | null,
): Gdk.Texture | null {
  const { scale, region } = placement
  const snapshot = Gtk.Snapshot.new()
  if (background) {
    const fill = new Graphene.Rect()
    fill.init(0, 0, Math.min(region.get_width(), mapWidth * scale), Math.min(region.get_height(), mapHeight * scale))
    snapshot.append_color(background, fill)
  }
  const cutter = new SpriteCutter()
  // Reused across the whole loop: one per tile triples the GI overhead of
  // the hottest loop in here.
  const target = new Graphene.Rect()
  for (const op of ops) {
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
  const node = snapshot.to_node()
  if (!node) return null
  try {
    return renderer.render_texture(node, region)
  } catch (error) {
    console.warn('[MapPreview] Failed to bake preview texture:', error)
    return null
  }
}
