import type { Graphic, Sprite, Tile, TileMap } from 'excalibur'
import { BakedChunksComponent } from '../components/baked-chunks.component.ts'
import { MapEditorComponent, type TileSpriteRef } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlaneTileMap } from '../resource/plane-tile-map.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { layerOrderIndex, sortRefsByLayerOrder } from './layer-order.ts'
import { collectHiddenLayerIds } from './layer-visibility.ts'
import { withoutTreesInGates } from './gate-picture.ts'
import { getSpritesAt } from './map-editor-shadow.service.ts'

/**
 * Tile graphics operations and sprite rendering.
 *
 * Read shadow-state from {@link MapEditorComponent} on the TileMap.
 * The TileMap's `MapEditorComponent` is added when the MapResource enters a
 * scene; calling these functions before that point is a programmer error and
 * surfaces as an early return + warning.
 *
 * Every graphic of a tile comes from {@link tileGraphic}, at first and on
 * every later paint, so the two cannot disagree.
 */

/** One picture per sprite and opacity, for as long as the sprite is there. */
const pictures = new WeakMap<Sprite, Map<number, Sprite>>()

type TilePictures = Pick<SpriteSetResource, 'animations' | 'sprites'>

/**
 * What a tile shows for `ref`: its animation where there is one, else its
 * sprite; `null` when the set has neither. An animation ticks, so each tile has
 * its own. A sprite is the same object wherever it is shown, so never change it:
 * a copy for each of the 20,000 tiles of a large map took a third of the time it
 * takes to build that map.
 */
export function tileGraphic(set: TilePictures, ref: TileSpriteRef, opacity = 1): Graphic | null {
  const animation = ref.animationId ? set.animations[ref.animationId] : undefined
  if (animation) {
    const own = animation.clone()
    own.opacity = opacity
    return own
  }
  const sprite = set.sprites[ref.spriteId]
  if (!sprite) return null
  const byOpacity = pictures.get(sprite) ?? new Map<number, Sprite>()
  pictures.set(sprite, byOpacity)
  let picture = byOpacity.get(opacity)
  if (!picture) {
    picture = sprite.clone()
    picture.opacity = opacity
    byOpacity.set(opacity, picture)
  }
  return picture
}

/**
 * Optional per-sprite opacity: how strongly the sprite is shown. Used by the
 * editor view mode (grid mode dims non-active-layer sprites) — runtime / play
 * paths leave it undefined to keep everything fully opaque.
 */
type TileGraphicOpacityProvider = (ref: TileSpriteRef) => number

/**
 * Rebuild one tile's graphics from the shadow: the visible refs on the
 * cell, in draw order. Draw order is the layers' order in
 * `MapData.layers` — the same rule the initial paint and the walk-on
 * lookup use — never the shadow's insertion order, which a live paint
 * appends to.
 */
export function rebuildAllTileGraphics(
  tileMap: TileMap,
  mapResource: MapResource,
  tile: Tile,
  opacityFor?: TileGraphicOpacityProvider,
): void {
  const editorComponent = tileMap.get(MapEditorComponent)
  if (!editorComponent) return

  const hiddenLayerIds = collectHiddenLayerIds(mapResource)
  const allSprites = getSpritesAt(editorComponent, tile.x, tile.y)
  // Filter out sprites whose layer is hidden — they stay in the
  // shadow state (so toggling visibility back on is a pure graphics
  // rebuild without re-loading from JSON) but we skip them at render.
  const visibleSprites = withoutTreesInGates(
    allSprites.filter((s) => !hiddenLayerIds.has(s.layerId)),
    mapResource,
    tile,
  )
  const sortedSprites = sortRefsByLayerOrder(visibleSprites, layerOrderIndex(mapResource.mapData?.layers ?? []))

  tile.clearGraphics()
  tileMap.get(BakedChunksComponent)?.markTileDirty(tile.x, tile.y)

  for (const ref of sortedSprites) {
    if (!ref?.spriteSetId || typeof ref.spriteId !== 'number') continue
    const spriteSet = mapResource.getSpriteSetResource(ref.spriteSetId)
    const graphic = spriteSet && tileGraphic(spriteSet, ref, opacityFor?.(ref))
    if (!graphic) continue
    try {
      tile.addGraphic(graphic)
    } catch (error) {
      // Single-sprite failure shouldn't abort the whole rebuild; log with
      // enough context to debug, then continue.
      console.error(`[TileGraphicsManager] Failed to add graphic ${ref.spriteSetId}#${ref.spriteId} to tile:`, error)
    }
  }
}

/**
 * Rebuild graphics on every tile in the supplied `TileMap`. Used after
 * a global state change that affects rendering for many tiles at once
 * — toggling `layer.visible`, reordering a layer, moving a layer to
 * another plane.
 *
 * Hot for huge maps — O(painted cells × sprites-per-tile) — but
 * called only on explicit user actions, not per frame.
 */
export function refreshAllTileGraphics(
  tileMap: TileMap,
  mapResource: MapResource,
  opacityFor?: TileGraphicOpacityProvider,
): void {
  tileMap.get(BakedChunksComponent)?.markAllDirty()
  // A cell with nothing on it has no tile yet, and nothing to draw anew.
  const tiles = tileMap instanceof PlaneTileMap ? tileMap.madeTiles() : tileMap.tiles
  for (const tile of tiles) rebuildAllTileGraphics(tileMap, mapResource, tile, opacityFor)
}
