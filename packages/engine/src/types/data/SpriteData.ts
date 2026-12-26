import type { SpriteDataBase } from './index'

/**
 * Represents a sprite instance placed in a map.
 * Extends SpriteDataBase with positioning and sprite reference information.
 *
 * Carries no depth of its own: which of two sprites on the same cell
 * draws on top is decided by their layers' order in `MapData.layers`
 * (see `LayerData`). A per-sprite `zIndex` used to exist here and was
 * removed with the other parallel ordering fields.
 *
 * @interface SpriteDataMap
 * @extends SpriteDataBase
 * @since 0.1.0
 */
export interface SpriteDataMap extends SpriteDataBase {
  /**
   * X coordinate in tile units (not pixels).
   * Represents the horizontal position on the tile grid.
   *
   * @type {number}
   * @minimum 0
   */
  x: number

  /**
   * Y coordinate in tile units (not pixels).
   * Represents the vertical position on the tile grid.
   *
   * @type {number}
   * @minimum 0
   */
  y: number

  /**
   * Reference to the sprite set containing this sprite.
   * Must correspond to a sprite set defined in the map's spriteSets array.
   *
   * @type {string}
   */
  spriteSetId: string

  /**
   * Reference to the sprite definition in the sprite set.
   * Index of the sprite within the sprite set's sprite array.
   *
   * @type {number}
   * @minimum 0
   */
  spriteId: number

  /**
   * Optional reference to an animation sequence.
   * If specified, the sprite will use the named animation instead of a static sprite.
   *
   * @type {string}
   * @optional
   */
  animationId?: string
}
