import type { Facing } from './data/Facing.ts'
import type { FileReference } from './reference/index.ts'

/** The title page a game opens with. Every value is optional; absent, the page is there in the skin's colour. */
export interface TitleConfig {
  /** `true` = no title page: the game begins at once. */
  skip?: boolean
  /** A picture behind the page (`type: 'image'`). It fills the screen, and what does not fit is cut off at two sides. */
  image?: FileReference
}

/**
 * Configuration for game project startup
 */
export interface GameStartupConfig {
  /**
   * ID of the initial map to load at game start
   */
  initialMapId: string

  /**
   * Initial player position (x coordinate)
   */
  initialX?: number

  /**
   * Initial player position (y coordinate)
   */
  initialY?: number

  /**
   * Initial player direction
   */
  initialDirection?: Facing

  /** The title page. Only a game that is really played shows it, never a test run in the editor. */
  title?: TitleConfig
}
