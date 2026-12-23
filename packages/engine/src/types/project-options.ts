import type { MapData } from './data/index.ts'

/**
 * Options for loading a game project
 */
export interface ProjectLoadOptions {
  /** Whether to preload all sprite sets */
  preloadAllSpriteSets?: boolean
  /** Whether to preload all maps */
  preloadAllMaps?: boolean
  /** Initial map ID to load */
  initialMapId?: string
  /**
   * The map data the host already holds. The engine then edits THAT object
   * instead of a second copy read from the file, so what the host saves and
   * what it searches is the map on the canvas. `undefined` for an id = read the file.
   */
  mapData?: (mapId: string) => MapData | undefined
}
