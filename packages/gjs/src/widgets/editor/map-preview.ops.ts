// Pure draw-op assembly for {@link MapPreview}: which tiles a bake
// paints, which atlas region each reads from and where it lands. GTK-free (the
// Gdk import is type-only) so it can be unit-tested — `map-preview.bake.ts`
// pulls in Gsk/Gtk for the actual rasterisation and cannot.

import type Gdk from '@girs/gdk-4.0'
import { isLayerDataVisible, type MapData } from '@pixelrpg/engine'

import type { GdkSpriteSheet } from '../../sprite/objects/GdkSpriteSheet'

/** One tile of a bake: where to read from the atlas and where to put it. */
export interface DrawOp {
  texture: Gdk.Texture
  /** Sprite location in the atlas (source coordinates, source pixels). */
  sx: number
  sy: number
  sw: number
  sh: number
  /** Tile position in the map (pre-scale, in map-pixel units). */
  tx: number
  ty: number
  tw: number
  th: number
}

/** A sprite-set's decoded sheet plus the global id range it covers. */
export interface SheetRange {
  spriteSetId: string
  start: number
  end: number
  sheet: GdkSpriteSheet
}

/** Where and how a bake paints: scale plus the map-pixel offset. */
export interface BakeOffset {
  scale: number
  offsetXMapPx: number
  offsetYMapPx: number
}

/**
 * Look up a sprite by its `(spriteSetId, spriteId)` reference and resolve it
 * to a renderable atlas region. The map format stores `spriteId` as a
 * **local** 0-based index within the named set.
 */
function resolveSpriteByLocalId(
  ranges: readonly SheetRange[],
  spriteSetId: string,
  localId: number,
): { texture: Gdk.Texture; x: number; y: number; width: number; height: number } | null {
  const sprite = ranges.find((r) => r.spriteSetId === spriteSetId)?.sheet.sprites[localId]
  const texture = sprite?.sourceTexture
  if (!sprite || !texture) return null
  return { texture, x: sprite.x, y: sprite.y, width: sprite.width, height: sprite.height }
}

/**
 * Build the per-tile draw ops for a map.
 *
 * Layer visibility goes through the engine's `isLayerDataVisible`, not a
 * local truthiness test: a descriptor with no `visible` key is VISIBLE,
 * and a truthy test here dropped such a layer from every preview while
 * the engine rendered it. `fingerprintMapData` must use the same
 * predicate — it is the cache key for what this function bakes.
 */
export function buildDrawOps(mapData: MapData, ranges: readonly SheetRange[]): DrawOp[] {
  const ops: DrawOp[] = []
  for (const layer of mapData.layers ?? []) {
    if (!isLayerDataVisible(layer) || !layer.sprites) continue
    for (const tile of layer.sprites) {
      const tx = tile.x * mapData.tileWidth
      const ty = tile.y * mapData.tileHeight
      const resolved = resolveSpriteByLocalId(ranges, tile.spriteSetId, tile.spriteId)
      if (!resolved) continue
      ops.push({
        texture: resolved.texture,
        sx: resolved.x,
        sy: resolved.y,
        sw: resolved.width,
        sh: resolved.height,
        tx,
        ty,
        tw: mapData.tileWidth,
        th: mapData.tileHeight,
      })
    }
  }
  return ops
}

/**
 * Where a tile lands, in whole bake pixels. Neighbours share an edge: between
 * edges inside a pixel what lies behind the map shows as a line. A tile smaller
 * than a pixel may get none.
 */
export function tileTarget(
  op: DrawOp,
  { scale, offsetXMapPx, offsetYMapPx }: BakeOffset,
): { x: number; y: number; w: number; h: number } {
  const x = Math.round((op.tx + offsetXMapPx) * scale)
  const y = Math.round((op.ty + offsetYMapPx) * scale)
  return {
    x,
    y,
    w: Math.round((op.tx + offsetXMapPx + op.tw) * scale) - x,
    h: Math.round((op.ty + offsetYMapPx + op.th) * scale) - y,
  }
}
