import type { FileReference } from './FileReference'

/**
 * Represents a reference to a sprite set file
 * Used in MapData to reference external sprite set files
 */
export interface SpriteSetReference extends FileReference {
  /**
   * The type is always 'spriteset' for sprite set references
   */
  type: 'spriteset'

  /**
   * The first global tile id of the set, counted within the map that holds this
   * reference. Loading a map fills in a missing one (`fillMissingFirstGids`).
   */
  firstGid: number

  /** Where a shipped game sorts it. A picture somebody imported has none, which tells the two apart (`shownCredits`). */
  category?: string
}
