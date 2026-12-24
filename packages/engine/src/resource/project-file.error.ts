import { getFilename } from '../utils/url'

/** A file of the game that could not be read: it is gone, or what it holds does not parse. */
export class ProjectFileError extends Error {
  /** The file's name, without its folders. */
  readonly file: string

  constructor(path: string, cause: unknown) {
    super(`Cannot read ${path}: ${cause}`, { cause })
    this.name = 'ProjectFileError'
    this.file = getFilename(path)
  }
}

/** Run `read` and blame the file at `path` for a failure, unless a file further in is already named. */
export async function readingProjectFile<T>(path: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    throw error instanceof ProjectFileError ? error : new ProjectFileError(path, error)
  }
}
