import type { ProjectStoreIo } from './project-store-persistence.ts'

/**
 * The files of a project store that touches no disk: nothing is there, and all that is written succeeds.
 * `own` is what a spec looks at. One for all specs and without a cast, so that the type check names this
 * place when the store learns something new.
 */
export function noFiles(own: Partial<ProjectStoreIo> = {}): ProjectStoreIo {
  return {
    writeText: () => true,
    writeBinary: () => true,
    copy: () => true,
    readBinary: () => null,
    remove: () => true,
    exists: () => false,
    pathInFolder: (folder, path) => folder + path,
    readInFolder: () => null,
    addInFolder: () => true,
    regrownSheet: () => null,
    readPictures: () => null,
    unnamedPictures: () => new Set(),
    editedPictures: () => null,
    searchedPictures: ({ data }) => data,
    ...own,
  }
}
