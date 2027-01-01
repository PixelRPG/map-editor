import type { SheetBuilding } from '../../resource/sheet-building.ts'
import type { ImageReference } from '../reference/index'
import type { CharacterAnimation } from './CharacterDefinition'
import type { AnimationData, EditorMetadata, Properties, SheetPoints, SpriteDataSet, TerrainData } from './index'

/**
 * What a sprite set is FOR — drives which gallery surfaces it:
 *  - `tileset`   → world-building tiles (Tiles view).
 *  - `character` → a character animation sheet (Cast view).
 *  - `clothes`   → gear drawn for the frames of a figure (the item dialog); nobody paints or walks with it.
 *
 * Absent on a {@link SpriteSetData} is treated as `tileset` (back-compat
 * with projects written before the character/tileset split).
 */
export type SpriteSetKind = 'tileset' | 'character' | 'clothes'

/** Cells of a sheet that are one picture together, such as a tall tree: the top left one, and how many each way. */
export interface SheetPiece {
  col: number
  row: number
  columns: number
  rows: number
  /** How many of its rows, from the top, are above the hero, like the crown of a tree. Absent = none. */
  above?: number
}

/**
 * Represents a sprite set that can be used in a map
 * Compatible with Excalibur.js graphics system
 */
export interface SpriteSetData {
  /**
   * Format version for compatibility
   */
  version: string

  /**
   * Unique identifier for the sprite set
   */
  id: string

  /**
   * Display name of the sprite set
   */
  name: string

  /**
   * Whether this set holds world tiles (`tileset`) or a character
   * animation sheet (`character`). Absent ⇒ `tileset`. Keeps character
   * sheets out of the Tiles gallery and vice-versa.
   */
  kind?: SpriteSetKind

  /**
   * Multiple image sources for the sprite set
   */
  image?: ImageReference

  /**
   * Width of an individual sprite in pixels
   */
  spriteWidth: number

  /**
   * Height of an individual sprite in pixels
   */
  spriteHeight: number

  /**
   * How tall one picture stands in the game, in map pixels; the width follows.
   * Absent ⇒ one pixel of the picture is one pixel of the map. A picture that
   * stands smaller than it was drawn is blended, not cut into hard pixels.
   */
  worldHeight?: number

  /**
   * Optional margin around sprites in pixels
   */
  margin?: number

  /**
   * Optional spacing between sprites in pixels
   */
  spacing?: number

  /**
   * Array of sprite definitions in this sprite set
   * Each sprite references a specific position in a sprite sheet
   */
  sprites: SpriteDataSet[]

  /**
   * The number of sprites columns (width of the sprite set)
   */
  columns: number

  /**
   * The number of sprites rows (height of the sprite set)
   */
  rows: number

  /**
   * Array of animation definitions (engine-level, for animated TILES /
   * object graphics — referenced by `animationId`).
   */
  animations?: AnimationData[]

  /**
   * Character animations OWNED by this sheet (kind: 'character', and 'clothes' for the same roles): the
   * directional roles (idle/walk-*) + any custom animations, as frame
   * indices into this set's sprites. A {@link CharacterDefinition} that
   * references this sheet inherits these — so several characters sharing
   * a sheet share its animations (edit once). Absent for tilesets.
   */
  characterAnimations?: CharacterAnimation[]

  /**
   * Where the hand and the head of the figure are, only where somebody put them right. The rest is read off
   * the picture (`services/figure-points.ts`).
   */
  points?: SheetPoints

  /**
   * Terrain brushes defined on this set — "paint Path and the edges
   * pick themselves". Additive and optional: a reader that ignores it
   * still loads the set and renders every map, and the maps themselves
   * store nothing about terrain. See {@link TerrainData}.
   */
  terrains?: TerrainData[]

  /**
   * The tile this set's own surfaces are drawn ON — the ground a brush
   * from this sheet normally sits on. Local sprite id.
   *
   * Only the editor reads it: the ground-brush dialog paints its sample
   * over this tile. Without one the dialog picks the sheet's first
   * fully opaque tile, which on a water sheet is water — and water
   * under a water brush hides the shores the sample exists to show.
   */
  floorSpriteId?: number

  /**
   * Which cells belong together. Only the editor reads it: a tap on one of them takes the whole picture as
   * the brush. A map stores the tiles one by one, as ever.
   */
  pieces?: SheetPiece[]

  /**
   * The buildings one makes of its tiles, as big as one likes. Only the editor reads it, and only what
   * `isSheetBuilding` says is one; the maps have plain tiles. Absent on the starter's sheet of an older game,
   * which borrows the starter's; an empty list is a sheet without any.
   */
  buildings?: SheetBuilding[]

  /**
   * Editor-specific metadata
   */
  editorData?: EditorMetadata

  /**
   * Optional custom properties
   */
  properties?: Properties
}
