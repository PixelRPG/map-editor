import type { GameProjectData, MapData } from './data/index.ts'

/**
 * Options for loading a game project
 */
export interface ProjectLoadOptions {
  /** Whether to preload all sprite sets */
  preloadAllSpriteSets?: boolean
  /** Whether to preload all maps */
  preloadAllMaps?: boolean
  /** The host opens a map of its own next: a start map that cannot be read does not stop the project. */
  startMapMayFail?: boolean
  /**
   * The host begins a run right after ({@link Engine.openGame}). The things of
   * the start map are built once, by that run, and not before for an editor nobody sees.
   */
  playsAtOnce?: boolean
  /** The map to open first; absent = the one the game starts on. */
  initialMapId?: string
  /**
   * The project the host already holds, used as it is instead of a second
   * copy read from the file: an edit the host makes is then one the engine
   * has. The engine only reads it. Absent = read the file.
   */
  projectData?: GameProjectData
  /**
   * The map data the host already holds. The engine then edits THAT object
   * instead of a second copy read from the file, so what the host saves and
   * what it searches is the map on the canvas. `undefined` for an id = read the file.
   */
  mapData?: (mapId: string) => MapData | undefined
  /**
   * The file with the picture of that sheet as it is now, read at once. Whoever plays along gets it
   * when somebody draws a new one while the run goes on. Absent = they see a stand-in until the next run.
   */
  pictureOf?: (spriteSetId: string) => Uint8Array | null
}
