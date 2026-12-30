import { type GameProjectResource, MAX_FILE_BYTES, type ProjectFileKind, type ProjectFiles } from '@pixelrpg/engine'

import { pathInFolder, readFileInFolder } from './file-io.ts'
import { asPng } from './png-file.ts'

/** The folder of a project. */
export function folderOf({ path }: GameProjectResource): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/'))) || '.'
}

/** The pictures of a project for somebody else, none of them from outside its folder. */
export function filesOf(resource: GameProjectResource): ProjectFiles {
  const folder = folderOf(resource)
  return {
    holds: (path) => pathInFolder(folder, path) !== null,
    async read(path) {
      const bytes = readFileInFolder(folder, path, MAX_FILE_BYTES.picture)
      if (!bytes) throw new Error('no file in the project folder, or too large')
      return asPng(bytes)
    },
  }
}

/** The same for a sound, a title picture or a licence text, as it lies there. */
export function readerOf(resource: GameProjectResource): (path: string, kind: ProjectFileKind) => Uint8Array | null {
  const folder = folderOf(resource)
  return (path, kind) => readFileInFolder(folder, path, MAX_FILE_BYTES[kind])
}
