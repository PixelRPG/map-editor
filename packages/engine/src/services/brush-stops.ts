import { ActiveTerrainComponent, ActiveTileComponent } from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isAboveHero } from '../resource/sheet-piece.ts'
import { terrainPreviewSpriteIds } from '../resource/terrain.ts'
import { spriteCollisionRef } from '../resource/tile-collision.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { LayerPlane } from '../types/data/LayerData.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileSprite } from './map-editor-shadow.service.ts'
import { layerById } from './map-lookup.ts'
import { findSpriteInfoForTileId } from './sprite-info.resolver.ts'
import { pieceInHand } from './tall-piece.ts'
import { activeLayerId } from './tile-hit.ts'

/**
 * What the brush in the hand does to the hero where it is laid: `stops` them,
 * stops them in `some` places and lets them through in others, lies below their
 * feet (`floor`) or over their head (`above`).
 */
export type BrushStops = 'stops' | 'some' | 'floor' | 'above'

type Reach = 'stops' | 'floor' | 'above'

/** The middle of the nine pieces a ground brush shows itself with: what most of it is. */
const MIDDLE = 4

/** What the armed brush does to the hero, by the rules a run goes by; `null` with an empty hand. */
export function brushStops(scene: MapScene): BrushStops | null {
  const map = scene.mapResource
  if (!map) return null
  const plane = layerById(map.mapData, activeLayerId(scene))?.plane ?? 'ground'
  const found = new Set<Reach>()
  for (const { sprites, at } of cellsInHand(scene, map, plane)) {
    const reach = sprites.map((sprite) => reachOf(map, sprite, at))
    if (reach.length > 0) found.add(reach.includes('stops') ? 'stops' : reach[0])
  }
  // Behind the crown of a tree one walks, and nobody calls a tree a way for that.
  if (found.has('stops')) return found.has('floor') ? 'some' : 'stops'
  if (found.has('floor')) return 'floor'
  return found.has('above') ? 'above' : null
}

interface CellInHand {
  readonly sprites: readonly TileSprite[]
  readonly at: LayerPlane
}

function cellsInHand(scene: MapScene, map: MapResource, plane: LayerPlane): CellInHand[] {
  const piece = pieceInHand(scene)?.piece
  if (piece) {
    const count = Math.max(0, ...piece.layers.map(({ cells }) => cells.length))
    return Array.from({ length: count }, (_, index) => {
      const layers = piece.layers.filter(({ cells }) => (cells[index]?.length ?? 0) > 0)
      // What stops at any height stops, so one cell is asked about as one.
      const low = layers.filter((layer) => layer.plane !== 'overlay')
      const [own, at] = low.length > 0 ? [low, low[0].plane] : [layers, 'overlay' as const]
      return { sprites: own.flatMap(({ cells }) => cells[index]), at }
    })
  }
  const terrain = SessionState.get(scene, ActiveTerrainComponent)?.address
  if (terrain) {
    const data = map
      .getSpriteSetResource(terrain.spriteSetId)
      ?.data?.terrains?.find(({ id }) => id === terrain.terrainId)
    const spriteId = data && terrainPreviewSpriteIds(data)[MIDDLE]
    return typeof spriteId === 'number'
      ? [{ sprites: [{ spriteSetId: terrain.spriteSetId, spriteId }], at: plane }]
      : []
  }
  const ids = SessionState.get(scene, ActiveTileComponent)?.stamp.spriteIds ?? []
  return ids.flatMap((id) => {
    const sprite = findSpriteInfoForTileId(map, id)
    return sprite ? [{ sprites: [sprite], at: plane }] : []
  })
}

function reachOf(map: MapResource, { spriteSetId, spriteId }: TileSprite, at: LayerPlane): Reach {
  const sheet = map.getSpriteSetResource(spriteSetId)?.data
  const stops = spriteCollisionRef(sheet?.sprites.find(({ id }) => id === spriteId)).solid
  if (at !== 'overlay') return stops ? 'stops' : 'floor'
  return stops && !isAboveHero(sheet, spriteId) ? 'stops' : 'above'
}
