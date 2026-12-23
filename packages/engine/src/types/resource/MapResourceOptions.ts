import type { SpriteSetResource } from '../../resource/SpriteSetResource'
import type { MapData } from '../data/index.ts'
import type { ResourceOptions } from '../ResourceOptions'

export interface MapResourceOptions extends ResourceOptions {
  /**
   * Plugin will operate in headless mode and skip all graphics related
   * excalibur items including creating ImageSource's
   * Default false.
   */
  headless?: boolean

  /**
   * Pre-loaded SpriteSetResources keyed by sprite-set ID.
   * When provided, MapResource reuses these instead of loading from disk.
   * Typically passed by GameProjectResource which preloads all project
   * sprite sets upfront.
   */
  preloadedSpriteSets?: Map<string, SpriteSetResource>

  /** Already-loaded map data to use instead of reading the file. Shared, not copied. */
  mapData?: MapData
}
