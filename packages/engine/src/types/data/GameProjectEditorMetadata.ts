import type { Properties } from './index'

/**
 * Marks a project as the one a person takes their first steps in. The tasks
 * are the same everywhere (the editor owns them); the mark only names what
 * they are about. A mark that points at nothing is as good as none.
 */
export interface FirstStepsMark {
  /** The map the tasks are done on. Its hero starts where the map's own spawn point is. */
  mapId: string
  /** `ObjectPlacement.id` of the sign that is read and given a new text. */
  signId: string
}

/**
 * Editor-specific metadata for game projects
 */
export interface GameProjectEditorMetadata {
  /**
   * Project author information
   */
  author?: string

  /**
   * Project description
   */
  description?: string

  /**
   * Project version
   */
  version?: string

  /**
   * Last modified date
   */
  lastModified?: string

  /** The guided first tasks this project offers, see {@link FirstStepsMark}. */
  firstSteps?: FirstStepsMark

  /**
   * Custom editor properties
   */
  properties?: Properties
}
