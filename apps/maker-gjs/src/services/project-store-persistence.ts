import GLib from '@girs/glib-2.0'
import {
  type EntityDefinition,
  type GameProjectData,
  GameProjectFormat,
  isOfNewerMaker,
  type MapData,
  MapFormat,
  type SpriteSetData,
  SpriteSetFormat,
} from '@pixelrpg/engine'
import { contentMark } from './content-mark.ts'
import {
  addFileInFolder,
  copyFile,
  deleteFile,
  fileExists,
  pathInFolder,
  readBinaryFile,
  readFileInFolder,
  writeBinaryFile,
  writeTextFile,
} from './file-io.ts'
import { editedPictures, readPictures, regrownSheet, unnamedPictures } from './sheet-file.ts'
import { searchedPictures } from './starter-names.ts'

/**
 * The disk half of `ProjectStore`: path construction plus the three
 * serialise-and-write pairs (`game-project.json`,
 * `spritesets/<id>.json`, `maps/<id>.json`). Kept apart from the store
 * so the write policy — best-effort, in-memory state stays
 * authoritative, a failure reports `false` and the caller decides
 * whether to toast — lives in one readable place.
 */

/** Injectable file-IO seam (defaults to the shared Gio helpers) so specs can record writes. */
export interface ProjectStoreIo {
  writeText: typeof writeTextFile
  writeBinary: typeof writeBinaryFile
  copy: typeof copyFile
  readBinary: typeof readBinaryFile
  remove: typeof deleteFile
  exists: typeof fileExists
  /** The three below take a path in the project folder and never follow a link out of it. */
  pathInFolder: typeof pathInFolder
  readInFolder: typeof readFileInFolder
  addInFolder: typeof addFileInFolder
  regrownSheet: typeof regrownSheet
  readPictures: typeof readPictures
  unnamedPictures: typeof unnamedPictures
  editedPictures: typeof editedPictures
  searchedPictures: typeof searchedPictures
}

/** The real Gio-backed IO the store uses outside tests. */
export const DEFAULT_PROJECT_STORE_IO: ProjectStoreIo = {
  writeText: writeTextFile,
  writeBinary: writeBinaryFile,
  copy: copyFile,
  readBinary: readBinaryFile,
  remove: deleteFile,
  exists: fileExists,
  pathInFolder,
  readInFolder: readFileInFolder,
  addInFolder: addFileInFolder,
  regrownSheet,
  readPictures,
  unnamedPictures,
  editedPictures,
  searchedPictures,
}

/**
 * Whether `file` lies in the folder of the game at `projectPath` itself: a game
 * can come from somebody else, and a link in it can lead anywhere on this disk.
 * The folder may be reached through one.
 */
function isInGame(io: Pick<ProjectStoreIo, 'pathInFolder'>, projectPath: string, file: string): boolean {
  const folder = projectPath.slice(0, projectPath.lastIndexOf('/') + 1)
  return file.startsWith(folder) && io.pathInFolder(folder, file.slice(folder.length)) !== null
}

/**
 * `io` that reads, writes and deletes in the folder of the open game only: what
 * it reads goes to friends as well. What is refused answers as a missing file
 * or a full disk does.
 */
export function insideGame(io: ProjectStoreIo, projectPath: () => string | undefined): ProjectStoreIo {
  const inside = <T>(file: string, touch: () => T, refused: T): T => {
    if (isInGame(io, projectPath() ?? '', file)) return touch()
    console.warn('[project-store-persistence] This is outside the folder of the game, not touched:', file)
    return refused
  }
  return {
    ...io,
    writeText: (path, text) => inside(path, () => io.writeText(path, text), false),
    writeBinary: (path, bytes) => inside(path, () => io.writeBinary(path, bytes), false),
    readBinary: (path) => inside(path, () => io.readBinary(path), null),
    copy: (from, to) => inside(to, () => io.copy(from, to), false),
    remove: (path) => inside(path, () => io.remove(path), false),
  }
}

/** The three filenames a project sprite set owns. */
export interface SpriteSetPaths {
  /** Descriptor-relative image filename (`<id>.png`) — what `data.image.path` carries. */
  imageFile: string
  /** Absolute path of `spritesets/<id>.png`. */
  image: string
  /** Absolute path of `spritesets/<id>.json`. */
  descriptor: string
}

/**
 * Locate a sprite set's files next to the project's `game-project.json`.
 * Callers that pass a PEER-supplied id must gate on
 * {@link isPlainFilename} first — this builder does not validate.
 */
export function spriteSetPaths(projectPath: string, id: string): SpriteSetPaths {
  const spriteSetDir = GLib.build_filenamev([GLib.path_get_dirname(projectPath), 'spritesets'])
  const imageFile = `${id}.png`
  return {
    imageFile,
    image: GLib.build_filenamev([spriteSetDir, imageFile]),
    descriptor: GLib.build_filenamev([spriteSetDir, `${id}.json`]),
  }
}

/** Where a new window picture goes. Named after what is in it, so two different ones never meet at one path. */
export function newSkinPicturePath(bytes: Uint8Array): string {
  return `ui/skin-${contentMark(bytes)}.png`
}

/**
 * Write a window picture to `path`, relative to the project. `false` when that
 * failed, or when another file is there already: nothing is overwritten.
 */
export function writeSkinPicture(io: ProjectStoreIo, projectPath: string, path: string, bytes: Uint8Array): boolean {
  const file = projectFile(projectPath, path)
  if (!io.exists(file)) return io.addInFolder(GLib.path_get_dirname(projectPath), path, bytes)
  const there = io.readBinary(file)
  return there?.length === bytes.length && there.every((byte, i) => byte === bytes[i])
}

/** The absolute path of a project-relative one that has been checked. */
export function projectFile(projectPath: string, path: string): string {
  return GLib.build_filenamev([GLib.path_get_dirname(projectPath), path])
}

/** Where a project map's file lives, and how `game-project.json` refers to it. */
export interface MapPaths {
  /** Project-relative reference path, what `MapReference.path` carries. */
  referencePath: string
  /** The absolute path of the file. */
  file: string
  /** The project file they belong to. */
  project: string
}

/**
 * Where a map's file lives: where `named`, the project's own reference to it,
 * says, and `maps/<id>.json` for a new one. Callers that pass a PEER-supplied
 * id must gate on {@link isPlainFilename} first — this builder does not validate.
 */
export function mapPaths(projectPath: string, id: string, named?: string): MapPaths {
  const referencePath = named ?? `./maps/${id}.json`
  const path = GLib.build_filenamev([GLib.path_get_dirname(projectPath), referencePath])
  return {
    referencePath,
    file: GLib.canonicalize_filename(path, null) ?? path,
    project: projectPath,
  }
}

/**
 * Whether `file` is one a map of the project at `projectPath` may have: a
 * `.json` in its folder, not behind a link, and not the project file itself.
 */
export function isMapFileOf(io: Pick<ProjectStoreIo, 'pathInFolder'>, projectPath: string, file: string): boolean {
  return file !== projectPath && file.endsWith('.json') && isInGame(io, projectPath, file)
}

/**
 * Serialise a map back to its file. A map's place is read from the project
 * file, which may be somebody else's, so one outside the project folder
 * or behind a link is refused here again. Returns `false` when it was, when the
 * write failed or the map could not be opened again (`MapFormat.serialize`) — same
 * two-outcome contract as {@link writeProjectData}, so the create path
 * can write-then-commit: a map that cannot be saved is never
 * registered in `game-project.json` and never broadcast.
 */
export function writeMapData(
  io: Pick<ProjectStoreIo, 'writeText' | 'pathInFolder'>,
  projectPath: string,
  filePath: string,
  data: MapData,
): boolean {
  if (!isMapFileOf(io, projectPath, filePath)) {
    console.warn('[project-store-persistence] This is no file for a map of the project, not written:', filePath)
    return false
  }
  try {
    return io.writeText(filePath, MapFormat.serialize(data))
  } catch (err) {
    console.warn('[project-store-persistence] Failed to persist map:', err)
    return false
  }
}

/**
 * Delete a project map's file, and never another one. Best-effort — a
 * failed delete doesn't abort the in-memory removal (the reference is gone
 * either way; an orphaned file is harmless).
 */
export function deleteMapFile(io: ProjectStoreIo, paths: MapPaths): void {
  if (isMapFileOf(io, paths.project, paths.file)) io.remove(paths.file)
}

/** How {@link writeProjectData} went. */
export interface ProjectWrite {
  readonly written: boolean
  /** The entities the file does not take. It keeps what it had of them, and the rest is written. */
  readonly heldBack: readonly EntityDefinition[]
  /** Those that can do something only a newer maker knows. They are written as they are. */
  readonly ofNewer: readonly EntityDefinition[]
}

/**
 * Serialise the in-memory `GameProjectData` back to disk. One entity the format
 * refuses does not stop the others: the file keeps the version it has of it.
 * The caller tells the person; the in-memory state stays as it is so the UI
 * doesn't snap back to old values.
 */
export function writeProjectData(io: ProjectStoreIo, projectPath: string, data: GameProjectData): ProjectWrite {
  const library = data.entityLibrary ?? []
  // Each is checked once: an edit writes the whole library.
  const errors = new Map(library.map((def) => [def, GameProjectFormat.entityError(def)]))
  const wrong = library.filter((def) => errors.get(def) !== null)
  const ofNewer = wrong.filter(isOfNewerMaker)
  const heldBack = wrong.filter((def) => !ofNewer.includes(def))
  for (const def of ofNewer) errors.set(def, null)
  try {
    const saveable = heldBack.length > 0 ? withSavedVersions(io, projectPath, data, heldBack) : data
    return { written: io.writeText(projectPath, GameProjectFormat.serialize(saveable, errors)), heldBack, ofNewer }
  } catch (err) {
    console.warn('[ProjectStore] Failed to persist project:', err)
    return { written: false, heldBack: [], ofNewer: [] }
  }
}

/** `data` with each entity of `refused` as the file has it, and without the ones it does not know. Throws when the file cannot be read. */
function withSavedVersions(
  io: ProjectStoreIo,
  projectPath: string,
  data: GameProjectData,
  refused: readonly EntityDefinition[],
): GameProjectData {
  const exists = io.exists(projectPath)
  const bytes = exists ? io.readBinary(projectPath) : null
  if (exists && !bytes)
    throw new Error(`"${projectPath}" cannot be read, so what it has of the refused entities is unknown`)
  const inFile = bytes ? GameProjectFormat.open(new TextDecoder().decode(bytes)).entityLibrary : []
  const entityLibrary = data.entityLibrary?.flatMap((def) => {
    if (!refused.includes(def)) return [def]
    console.warn(`[ProjectStore] "${def?.id}" is not saved: ${GameProjectFormat.entityError(def)}`)
    return inFile?.filter(({ id }) => id === def?.id) ?? []
  })
  return { ...data, entityLibrary }
}

/**
 * Serialise a sprite set's descriptor back to `spritesets/<id>.json`.
 * Returns `false` when the write failed or the data did not survive the
 * format's validation — same two-outcome contract as
 * {@link writeProjectData}, so no caller has to wrap this in a
 * try/catch of its own. Without the guard a `SpriteSetFormat.serialize`
 * throw escaped all the way out of `ProjectStore`, which — on the
 * inbound-peer path — meant the in-memory descriptor was already
 * replaced and no change event ever fired.
 */
export function writeSpriteSetDescriptor(io: ProjectStoreIo, descriptorPath: string, data: SpriteSetData): boolean {
  try {
    return io.writeText(descriptorPath, SpriteSetFormat.serialize(data))
  } catch (err) {
    console.warn('[ProjectStore] Failed to persist sprite set:', err)
    return false
  }
}

/** Read `spritesets/<id>.json` of the game, or the one of a starter pack; `null` when it cannot be read. */
export function readSpriteSetDescriptor(path: string): SpriteSetData | null {
  try {
    const [ok, bytes] = GLib.file_get_contents(path)
    return ok ? (JSON.parse(new TextDecoder().decode(bytes)) as SpriteSetData) : null
  } catch (err) {
    console.warn('[ProjectStore] Could not read the starter pack descriptor:', err)
    return null
  }
}

/**
 * Delete a project sprite set's `<id>.png` + `<id>.json`. Best-effort —
 * a failed delete doesn't abort the in-memory removal (the reference is
 * gone either way; an orphaned file is harmless).
 */
export function deleteSpriteSetFiles(io: ProjectStoreIo, paths: SpriteSetPaths): void {
  io.remove(paths.image)
  io.remove(paths.descriptor)
}
