import type Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import {
  type EntityDefinition,
  isPieceStamp,
  type MapPiece,
  type PieceStamp,
  resolvePlacementDefinition,
  type TileStamp,
} from '@pixelrpg/engine'
import { RECENT_SWATCH_PX } from '@pixelrpg/gjs'
import { PIECE_KEY_PREFIX } from '../../services/brush-keys.ts'
import { visualOf } from '../../services/entity-visuals.ts'
import { pieceName } from '../../services/piece-words.ts'
import type { LoadedProject } from '../../services/project-loader.ts'
import { loadObjectSheets, type ObjectSheets } from './object-descriptors.ts'

export interface HeldPiece {
  readonly stamp: TileStamp
  readonly name: string
  /** `null` until its sheets are read. */
  picture: Gdk.Paintable | null
}

/** How big a tile is drawn before the picture is made small. */
const TILE_PX = 16

type Resource = LoadedProject['resource']

/**
 * The pieces of the map the strip shows, by their brush key. They live as long
 * as the project is open: what a saved one would show may be gone the next day.
 */
export class HeldPieces {
  private readonly pieces = new Map<string, HeldPiece>()
  private taken = 0

  get(key: string): HeldPiece | undefined {
    return this.pieces.get(key)
  }

  /** The key of the piece in `stamp`, whichever map its ids were made for. */
  keyOf(stamp: TileStamp | null | undefined): string | null {
    if (!isPieceStamp(stamp)) return null
    for (const [key, held] of this.pieces) if (held.stamp.piece === stamp.piece) return key
    return null
  }

  /** `name` = what it is called, where it has more of one than its size. */
  add(stamp: TileStamp, name = pieceName(stamp)): string {
    const key = `${PIECE_KEY_PREFIX}${++this.taken}`
    this.pieces.set(key, { stamp, name, picture: null })
    return key
  }

  /** Forget all but the pieces in `keys`. */
  keep(keys: readonly string[]): void {
    for (const key of this.pieces.keys()) if (!keys.includes(key)) this.pieces.delete(key)
  }

  /** Draw the picture of `key`; answers whether there is one now. */
  async draw(key: string, resource: Resource): Promise<boolean> {
    const held = this.pieces.get(key)
    if (!held?.stamp.piece) return false
    const things = thingTiles(held.stamp.piece, resource.data?.entityLibrary ?? [])
    const ids = [...held.stamp.piece.layers.flatMap(({ cells }) => cells.flat()), ...things].map((t) => t.spriteSetId)
    const sheets = await loadObjectSheets(resource, new Set(ids))
    held.picture = pictureOf({ ...held.stamp, piece: held.stamp.piece }, sheets, holesIn(resource), { things })
    return held.picture !== null
  }
}

type Holes = (spriteSetId: string, spriteId: number) => boolean

/** Whether a tile lets one see what is under it, as the sheets of `resource` have it. */
export const holesIn =
  ({ spriteSets }: Pick<Resource, 'spriteSets'>): Holes =>
  (id, sprite) =>
    Boolean(spriteSets.get(id)?.hasHoles(sprite))

/** The picture of a thing in the cell where it stands. */
export interface ThingTile {
  readonly x: number
  readonly y: number
  readonly spriteSetId: string
  readonly spriteId: number
}

/** The doors, signs and people of a piece: without its door a house looks closed. */
function thingTiles({ things = [] }: MapPiece, library: readonly EntityDefinition[]): ThingTile[] {
  return things.flatMap(({ x, y, placement }) => {
    const visual = visualOf(resolvePlacementDefinition(placement, [...library]))
    return visual ? [{ x, y, ...visual }] : []
  })
}

/** The piece as it looks on the map, in the middle of a square: the swatches are square. */
export function pictureOf(
  { columns, rows, piece: { layers } }: PieceStamp,
  sheets: ObjectSheets,
  holes: Holes,
  { things = [], px = RECENT_SWATCH_PX }: { things?: readonly ThingTile[]; px?: number } = {},
): Gdk.Paintable | null {
  const side = Math.max(columns, rows)
  const snapshot = new Gtk.Snapshot()
  for (let index = 0; index < columns * rows; index++) {
    const stack = layers.flatMap(({ cells }) => cells[index] ?? [])
    // What is under a tile without holes is not seen and need not be drawn.
    const floor = stack.findLastIndex(({ spriteSetId, spriteId }) => !holes(spriteSetId, spriteId))
    snapshot.save()
    const x = (side - columns) / 2 + (index % columns)
    const y = (side - rows) / 2 + Math.floor(index / columns)
    snapshot.translate(new Graphene.Point({ x: x * TILE_PX, y: y * TILE_PX }))
    const standing = things.filter((thing) => thing.y * columns + thing.x === index)
    for (const { spriteSetId, spriteId } of [...stack.slice(Math.max(0, floor)), ...standing]) {
      sheets.get(spriteSetId)?.sprites[spriteId]?.createPaintable().snapshot(snapshot, TILE_PX, TILE_PX)
    }
    snapshot.restore()
  }
  const node = snapshot.to_node()
  return node ? swatchOf(node, side * TILE_PX, px) : null
}

/**
 * One picture of `node`, `px` big, for the strip as big as a swatch: that one grows with what is in
 * it. Tiles scaled down one by one would show a light line between them.
 */
export function swatchOf(node: Gsk.RenderNode, side: number, px = RECENT_SWATCH_PX): Gdk.Paintable | null {
  const renderer = new Gsk.CairoRenderer()
  renderer.realize(null)
  const texture = renderer.render_texture(node, rect(side))
  renderer.unrealize()
  const snapshot = new Gtk.Snapshot()
  snapshot.append_scaled_texture(texture, Gsk.ScalingFilter.TRILINEAR, rect(px))
  return snapshot.to_paintable(new Graphene.Size({ width: px, height: px }))
}

function rect(side: number): Graphene.Rect {
  return new Graphene.Rect().init(0, 0, side, side)
}
