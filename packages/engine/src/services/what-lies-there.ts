import { MapEditorComponent, type TileSpriteRef } from '../components/map-editor.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { LAYER_PLANES, type LayerPlane } from '../types/data/LayerData.ts'
import { areObjectsVisible } from './editor-view.ts'
import { layerOrderIndex, sortRefsByLayerOrder } from './layer-order.ts'
import { isLayerVisible } from './layer-visibility.ts'
import { getSpritesAt } from './map-editor-shadow.service.ts'
import type { TilePoint } from './map-piece.ts'

/** What one sees first on a tile of the map. */
export interface TileContent {
  readonly tile: Pick<TileSpriteRef, 'spriteSetId' | 'spriteId'> | null
  readonly thing: ObjectPlacement | null
}

const FROM_THE_TOP = [...LAYER_PLANES].reverse()

/** The topmost picture and the topmost thing at `at`, of what is shown. */
export function whatLiesAt(scene: MapScene, at: TilePoint): TileContent {
  const { mapResource } = scene
  const isShown = ({ layerId }: { layerId: string }) => isLayerVisible(mapResource, layerId)
  const order = layerOrderIndex(mapResource.mapData?.layers ?? [])
  const topOf = (plane: LayerPlane) => {
    const editor = mapResource.getTileMapForPlane(plane)?.get(MapEditorComponent)
    const refs = editor ? getSpritesAt(editor, at.x, at.y).filter(isShown) : []
    return sortRefsByLayerOrder(refs, order).at(-1)
  }
  const things = areObjectsVisible(scene) ? (mapResource.mapData?.objectPlacements ?? []) : []
  return {
    tile: FROM_THE_TOP.map(topOf).find((ref) => ref !== undefined) ?? null,
    thing:
      things
        .filter(({ tileX, tileY }) => tileX === at.x && tileY === at.y)
        .filter(isShown)
        .at(-1) ?? null,
  }
}
