import { isProjectRelativePath, soundPathError } from '../types/data/SoundEntry.ts'
import type { GameProjectData, MapData, SpriteSetData } from '../types/index.ts'
import { assertSafeRelativePath, snapshotDirname } from './snapshot-paths.ts'

/**
 * The paths and file-name ids INSIDE a project, a map or a sprite set that
 * came from somebody else. The app later joins them with the project folder to
 * read and to save, so they get the same check as the files that came beside
 * them. Each function throws on the first one that would leave the project.
 */

/** Where the files of a map are named from; the maker puts every map there. */
export const MAP_FOLDER = 'maps'

/** True when `name` can be a file name as it stands: one segment, no `..`, no NUL. */
export function isPlainFilename(name: unknown): name is string {
  return (
    typeof name === 'string' && name.length > 0 && !/[\\/]/.test(name) && !name.includes('..') && !name.includes('\0')
  )
}

/** Like {@link isProjectRelativePath} for a path named from `folder`, so `../spritesets/a.json` in a map is fine. */
export function staysInProject(folder: string, path: unknown): path is string {
  if (typeof path !== 'string') return false
  const segments = path.split('/')
  let depth = folder.split('/').filter((segment) => segment && segment !== '.').length
  let up = 0
  while (segments[up] === '..' || segments[up] === '.') {
    if (segments[up] === '..' && --depth < 0) return false
    up++
  }
  return isProjectRelativePath(segments.slice(up).join('/'))
}

function refuse(field: string, value: unknown): never {
  throw new Error(`${field} is not allowed in a project from somebody else: ${JSON.stringify(value)}`)
}

function assertId(id: unknown, field: string): void {
  if (!isPlainFilename(id)) refuse(field, id)
}

function assertInside(path: unknown, field: string): void {
  if (!isProjectRelativePath(path)) refuse(field, path)
}

const listOf = <T>(list: readonly T[] | undefined): readonly T[] => (Array.isArray(list) ? list : [])

/** A picture the project may do without: only a path that is there has to be a good one. */
function assertPicture(picture: { path?: unknown } | undefined, field: string): void {
  if (picture?.path !== undefined) assertInside(picture.path, field)
}

export function assertProjectPaths(project: GameProjectData): void {
  for (const map of listOf(project.maps)) {
    assertId(map?.id, 'project.maps[].id')
    assertInside(map.path, 'project.maps[].path')
  }
  for (const set of listOf(project.spriteSets)) {
    assertId(set?.id, 'project.spriteSets[].id')
    assertInside(set.path, 'project.spriteSets[].path')
  }
  for (const sound of listOf(project.sounds)) {
    if (soundPathError(sound?.path) !== null) refuse('project.sounds[].path', sound?.path)
    if (sound.licenseFile !== undefined) assertInside(sound.licenseFile, 'project.sounds[].licenseFile')
  }
  assertPicture(project.ui?.skin?.image, 'project.ui.skin.image.path')
  assertPicture(project.startup?.title?.image, 'project.startup.title.image.path')
}

/** @param folder where the map's file is, relative to the project. */
export function assertMapPaths(map: MapData, folder = MAP_FOLDER): void {
  assertId(map.id, 'map.id')
  for (const set of listOf(map.spriteSets)) {
    assertId(set?.id, 'map.spriteSets[].id')
    if (!staysInProject(folder, set.path)) refuse('map.spriteSets[].path', set.path)
  }
}

/** The picture may also be inside the descriptor (`data:`) or on the web, as a project of one's own may have it. */
export function assertSpriteSetPaths(set: SpriteSetData, descriptorPath: string): void {
  assertId(set.id, 'spriteSet.id')
  const path: unknown = set.image?.path
  if (path === undefined || (typeof path === 'string' && /^(data|https?):/i.test(path))) return
  if (!staysInProject(snapshotDirname(descriptorPath), path)) refuse('spriteSet.image.path', path)
}

/** The files that come with a snapshot: where each goes, and what each names itself. */
export function assertSnapshotFiles(
  maps: ReadonlyArray<{ path: string; data: MapData }>,
  spriteSets: ReadonlyArray<{ path: string; data: SpriteSetData; images?: ReadonlyArray<{ path: string }> }>,
): void {
  for (const { path, data } of maps) {
    assertSafeRelativePath(path, 'maps[].path')
    assertMapPaths(data, snapshotDirname(path))
  }
  for (const { path, data, images } of spriteSets) {
    assertSafeRelativePath(path, 'spriteSets[].path')
    assertSpriteSetPaths(data, path)
    for (const image of images ?? []) assertSafeRelativePath(image.path, 'spriteSets[].images[].path')
  }
}
