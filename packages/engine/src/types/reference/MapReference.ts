import type { FileReference } from './FileReference'

/**
 * Reference to a map file
 */
export interface MapReference extends FileReference {
  /**
   * Identifier for this map in the project
   */
  id: string

  /**
   * Display name of the map
   */
  name?: string

  /**
   * The name in other languages; read both with `nameText`. Only here, not in
   * the map itself.
   */
  names?: Readonly<Record<string, string>>

  /**
   * Optional map category for organization
   */
  category?: string

  /**
   * The type is always 'map' for map references
   */
  type: 'map'
}
