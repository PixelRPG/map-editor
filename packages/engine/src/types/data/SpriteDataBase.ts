import type { ColliderShape, Properties } from './index'

/**
 * Base interface for common sprite properties.
 * Defines the fundamental attributes that all sprite types share.
 *
 * @interface SpriteDataBase
 * @since 0.1.0
 */
export interface SpriteDataBase {
  /**
   * Whether this sprite blocks movement/collisions when used as a tile.
   * When true, entities cannot pass through this sprite in the game world.
   *
   * @type {boolean}
   * @optional
   * @default false
   */
  solid?: boolean

  /**
   * Custom properties for the sprite.
   * Allows extending sprite functionality with arbitrary key-value pairs.
   *
   * @type {Properties}
   * @optional
   */
  properties?: Properties

  /**
   * Optional collision shapes for this sprite.
   * Defines precise collision boundaries beyond simple solid blocking.
   *
   * @type {ColliderShape[]}
   * @optional
   */
  colliders?: ColliderShape[]
}
