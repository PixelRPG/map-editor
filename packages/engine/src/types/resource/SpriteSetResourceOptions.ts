import type { SpriteSetData } from '../data/index'
import type { ResourceOptions } from '../ResourceOptions'

/**
 * Options for the SpriteSetResource loader
 */
export interface SpriteSetResourceOptions extends ResourceOptions {
  /**
   * When true, only loads the data without loading images
   * Useful for server-side or headless environments
   */
  headless?: boolean

  /**
   * Pre-built {@link SpriteSetData} to bypass JSON-file loading.
   * When set, `load()` skips the `loadTextFile` step and uses this
   * data directly, for a sprite-set that is in no file.
   *
   * The data's `image.path` may be a `data:` URL — `loadImage` /
   * `toFetchUrl` pass those through unchanged.
   */
  inlineData?: SpriteSetData
}
