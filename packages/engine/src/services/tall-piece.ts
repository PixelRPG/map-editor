import { PaintCellsCommand, type PaintedCell } from '../commands/paint-tile.command.ts'
import { ActiveLayerComponent, ActiveTileComponent } from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { pieceOfSprite, spriteOfPiece } from '../resource/sheet-piece.ts'
import { isPieceStamp, type PieceStamp, type TileStamp } from '../resource/tile-stamp.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { MapData } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE, type LayerData } from '../types/data/LayerData.ts'
import { SessionState } from '../utils/session-state.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import { copyTileSprite, getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import { layerById } from './map-lookup.ts'
import { findSpriteInfoForTileId } from './sprite-info.resolver.ts'
import { floorOnLayer, onFloor } from './tile-holes.ts'
import { findTileMapForLayer } from './tile-paint.service.ts'

/**
 * Pictures one walks behind: the sheet says how many rows of a tree are above
 * the hero (`SheetPiece.above`). In the hand such a picture is a piece of a map
 * with two layers, so it is laid like any other (`map-piece.ts`): the crown on
 * the layer above the hero, the trunk on the chosen one. The eraser finds both
 * again by their tiles, as a map keeps no more than those.
 */

const isAbove = ({ plane }: LayerData) => plane === 'overlay'
const isOpen = (layer: LayerData) => isLayerDataVisible(layer) && !layer.locked

/** The last piece made of a stamp. The ghost knows by it that nothing has changed. */
const made = new WeakMap<TileStamp, { readonly key: string; readonly piece: PieceStamp }>()

/** `stamp` as a piece with two layers, `null` where it lies on `layerId` as it is. */
export function tallPiece(
  map: MapResource | null | undefined,
  stamp: TileStamp | null | undefined,
  layerId: string | null | undefined,
): PieceStamp | null {
  const data = map?.mapData
  if (!map || !data || !stamp || stamp.rows < 2) return null
  const layer = layerById(data, layerId) ?? data.layers[0]
  // On the layer above the hero all of it is above them already.
  if (!layer || isAbove(layer) || !isOpen(layer)) return null
  const sprites = stamp.spriteIds.map((id) => findSpriteInfoForTileId(map, id))
  const above = rowsAbove(map, stamp, sprites)
  if (above === 0) return null
  const roofs = data.layers.filter(isAbove)
  // One that is locked is only taken when there is no other: then its part is left out, and the app says so.
  const roof = roofs.find(isOpen) ?? roofs[0]
  const key = JSON.stringify([data.id, layer.id, layer.plane, roof?.id, above, stamp.spriteIds])
  const known = made.get(stamp)
  if (known?.key === key) return known.piece
  const cells = (isCrown: boolean): TileSprite[][] =>
    sprites.map((sprite, index) =>
      sprite && index < above * stamp.columns === isCrown
        ? [{ spriteSetId: sprite.spriteSetId, spriteId: sprite.spriteId }]
        : [],
    )
  const piece: PieceStamp = {
    ...stamp,
    piece: {
      mapId: data.id,
      layers: [
        { layerId: layer.id, plane: layer.plane ?? DEFAULT_LAYER_PLANE, level: 0, cells: cells(false) },
        { layerId: roof?.id ?? '', plane: 'overlay', level: 0, cells: cells(true) },
      ],
    },
  }
  made.set(stamp, { key, piece })
  return piece
}

type SpriteInfo = ReturnType<typeof findSpriteInfoForTileId>

/** How many rows of the picture in the hand are above the hero; 0 for a part of a picture, or more than one. */
function rowsAbove(map: MapResource, { columns, rows }: TileStamp, sprites: readonly SpriteInfo[]): number {
  const first = sprites[0]
  const sheet = first && map.getSpriteSetResource(first.spriteSetId)?.data
  const found = sheet ? pieceOfSprite(sheet, first.spriteId) : null
  if (!first || !sheet || !found?.piece.above || found.x !== 0 || found.y !== 0) return 0
  const { piece } = found
  const isWhole =
    piece.columns === columns &&
    piece.rows === rows &&
    sprites.every(
      (sprite, i) =>
        sprite?.spriteSetId === first.spriteSetId &&
        sprite.spriteId === spriteOfPiece(sheet, piece, i % columns, Math.floor(i / columns)),
    )
  return isWhole ? (piece.above ?? 0) : 0
}

/** The piece the pencil and the bucket lay: one taken from a map, or a tall picture. `null` with any other brush. */
export function pieceInHand(scene: MapScene): PieceStamp | null {
  const stamp = SessionState.get(scene, ActiveTileComponent)?.stamp
  if (isPieceStamp(stamp)) return stamp
  return tallPiece(scene.mapResource, stamp, SessionState.get(scene, ActiveLayerComponent)?.layerId)
}

interface EraseRequest {
  readonly scene: MapScene
  /** The layer the eraser works on. */
  readonly layerId: string
  readonly tileX: number
  readonly tileY: number
}

/**
 * What the eraser takes at a tile where a tall picture lies: all of it, from
 * both layers. `null` where there is none, or where one cannot be sure: the
 * trunk is on another layer than the one that is worked on. A crown whose trunk
 * was painted over is on nobody's layer any more and goes too.
 */
export function buildTallEraseCommand({ scene, layerId, tileX, tileY }: EraseRequest): PaintCellsCommand | null {
  const map = scene.mapResource
  const data = map?.mapData
  const layer = layerById(data, layerId)
  if (!map || !data || !layer || !isOpen(layer) || !usesTallPieces(map, data)) return null
  const spritesAt = (id: string, x: number, y: number) => {
    const editor = findTileMapForLayer(scene, id)?.editor
    return editor ? getSpritesAt(editor, x, y, id) : []
  }
  // From above, because the eraser takes what one sees first.
  const roofs = data.layers.filter((it) => isAbove(it) && isOpen(it) && (!isAbove(layer) || it === layer)).reverse()
  const grounds = data.layers.filter((it) => !isAbove(it))
  for (const roof of [...roofs, ...(isAbove(layer) ? [] : [layer])]) {
    const top = spritesAt(roof.id, tileX, tileY).at(-1)
    const sheet = top && map.getSpriteSetResource(top.spriteSetId)?.data
    const found = sheet ? pieceOfSprite(sheet, top.spriteId) : null
    const above = found?.piece.above ?? 0
    if (!top || !sheet || !found || above === 0 || found.y < above !== isAbove(roof)) continue
    const { piece } = found
    const parts = Array.from({ length: piece.columns * piece.rows }, (_, index) => {
      const [x, y] = [index % piece.columns, Math.floor(index / piece.columns)]
      return {
        isCrown: y < above,
        tileX: tileX - found.x + x,
        tileY: tileY - found.y + y,
        spriteSetId: top.spriteSetId,
        spriteId: spriteOfPiece(sheet, piece, x, y),
      }
    })
    const on = (id: string) => (part: (typeof parts)[number]) => holds(spritesAt(id, part.tileX, part.tileY), part)
    const crown = parts.filter(({ isCrown }) => isCrown)
    const trunk = parts.filter(({ isCrown }) => !isCrown)
    const over = isAbove(roof) ? roof : roofs.find(({ id }) => crown.some(on(id)))
    // Somebody laid only this part of it.
    if (!over || !crown.some(on(over.id))) continue
    const under = grounds.find(({ id }) => trunk.some(on(id)))
    // A tree that stands on another layer is not what is worked on.
    if (under && !isAbove(layer) && under !== layer) continue
    if (under && !isOpen(under)) continue
    const cells = [
      ...crown.filter(on(over.id)).map((part) => ({ part, id: over.id })),
      ...(under ? trunk.filter(on(under.id)).map((part) => ({ part, id: under.id })) : []),
    ].map(({ part, id }): PaintedCell => {
      const previousSprites = spritesAt(id, part.tileX, part.tileY).map(copyTileSprite)
      const at = previousSprites.findLastIndex((sprite) => isSame(sprite, part))
      return {
        layerId: id,
        tileX: part.tileX,
        tileY: part.tileY,
        sprites: onFloor(previousSprites.toSpliced(at, 1), floorOnLayer(map, id)),
        previousSprites,
      }
    })
    return new PaintCellsCommand({ layerId, label: { verb: 'erase' }, cells })
  }
  return null
}

/** Most maps have none, and the eraser asks at every tile it crosses. */
function usesTallPieces(map: MapResource, { spriteSets }: MapData): boolean {
  return (spriteSets ?? []).some(({ id }) => map.getSpriteSetResource(id)?.data?.pieces?.some(({ above }) => above))
}

const isSame = (a: TileSprite, b: TileSprite) => a.spriteSetId === b.spriteSetId && a.spriteId === b.spriteId
const holds = (sprites: readonly TileSprite[], sprite: TileSprite) => sprites.some((it) => isSame(it, sprite))
