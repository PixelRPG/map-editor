import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import { SpriteSetFormat } from '../format/SpriteSetFormat.ts'
import { takenOff } from '../services/friends-work.ts'
import { isSkinFile, isSkinFilePath } from '../services/skin-file.ts'
import { copyHistory } from '../services/tile-history-copy.ts'
import { resolveUiSkin } from '../services/ui-skin.ts'
import { projectPathFrom } from '../services/received-file.ts'
import { isProjectRelativePath } from '../types/data/SoundEntry.ts'
import type { MapData, SpriteSetData } from '../types/index.ts'
import { bytesToBase64 } from '../utils/base64.ts'
import { loadBinaryFile, loadTextFile } from '../utils/file.ts'
import { getFilename } from '../utils/url.ts'
import { PROJECT_SNAPSHOT_VERSION, type ProjectSnapshot } from './project-snapshot.ts'
import { snapshotDirname } from './snapshot-paths.ts'

/**
 * Host side of the project-snapshot exchange: read the open project into the
 * wire shape a joiner can write to disk.
 */

/** How the files of the open project are reached. Both take a path inside the project folder. */
export interface ProjectFiles {
  /** Whether what is at `path` belongs to the project: `false` when a link leads there. */
  holds(path: string): boolean
  /** The bytes, or a rejection when there are none to give. */
  read(path: string): Promise<Uint8Array>
}

/** Good for a project from the web, where there are no links. */
const fetched = (resource: GameProjectResource): ProjectFiles => ({
  holds: () => true,
  read: (path) => loadBinaryFile(resource.resolvePath(path)),
})

/**
 * Capture the current project state as a {@link ProjectSnapshot}. Needs no
 * engine, so a host can be joined from any page. With one, the caller first
 * brings its painted tiles into the data (`Engine.releaseMap`).
 *
 * Read-only. The project and its maps are copies of the moment it is called, the
 * sheets are references to the live data; copy before mutating.
 */
export async function captureProjectSnapshot(
  resource: GameProjectResource,
  files: ProjectFiles = fetched(resource),
): Promise<ProjectSnapshot> {
  // As it is now: what is edited while the files are read is sent as an edit of its own. All of it, because a map has
  // its name here and in its file: new in one of them only, the edit looks done to the guest and the other stays old.
  const project = structuredClone(resource.data)
  const copies = new Map([...resource.maps].map(([id, { mapData }]) => [id, copyWithPast(mapData)]))
  const sheets = project.spriteSets.map(({ id, path }) => ({ id, path, loaded: resource.spriteSets.get(id)?.data }))
  // Loaded already, but what lies elsewhere on this disk is not the project's to give away.
  const file = getFilename(resource.path)
  if (!files.holds(file)) throw new Error(`"${file}" is not in the project folder and stays here`)
  for (const { path } of [...project.maps, ...project.spriteSets]) {
    const inside = projectPathFrom('', path)
    if (!inside || !files.holds(inside)) throw new Error(`"${path}" is not in the project folder and stays here`)
  }
  // What cannot be read here stays here: the other side then misses the same map or sheet, not the game.
  const maps = await Promise.all(
    project.maps.map(async ({ id, path }) => {
      const copy =
        copies.get(id) ??
        (await resource.loadMap(id).then(
          (map) => copyWithPast(map.mapData),
          () => null,
        ))
      return copy ? [{ path, ...copy }] : []
    }),
  )
  const spriteSets: ProjectSnapshot['spriteSets'] = []
  for (const { id, path, loaded } of sheets) {
    const data = loaded ?? (await readSheet(resource, id, path))
    if (data) spriteSets.push(await captureSpriteSet(files, { id, path, data }))
  }

  const skinPicture = await captureSkinPicture(resource, files)
  return {
    version: PROJECT_SNAPSHOT_VERSION,
    projectFilename: 'game-project.json',
    project,
    maps: maps.flat(),
    spriteSets,
    ...(skinPicture ? { skinPicture } : {}),
  }
}

/** A sheet that somebody just added is named, and its file is there, before it is loaded. */
async function readSheet(resource: GameProjectResource, id: string, path: string): Promise<SpriteSetData | null> {
  try {
    return SpriteSetFormat.deserialize(await loadTextFile(resource.resolvePath(path)))
  } catch (err) {
    console.warn(`[snapshot-capture] sprite-set "${id}" cannot be read and stays here:`, err)
    return null
  }
}

function copyWithPast(map: MapData): Omit<ProjectSnapshot['maps'][number], 'path'> {
  const [taken, history] = [takenOff(map), copyHistory(map)]
  return { data: copyOfMap(map), ...(taken ? { taken } : {}), ...(history ? { history } : {}) }
}

/** The map apart from what edits change in it. Tiles are replaced as whole lists, so those are safe to share. */
function copyOfMap(map: MapData): MapData {
  const { objectPlacements, zones } = map
  return {
    ...map,
    layers: map.layers.map((layer) => ({ ...layer })),
    ...(objectPlacements ? { objectPlacements: structuredClone(objectPlacements) } : {}),
    ...(zones ? { zones: structuredClone(zones) } : {}),
  }
}

/** The project's own window picture, or nothing when a run cannot draw from it here either. */
async function captureSkinPicture(resource: GameProjectResource, files: ProjectFiles): Promise<string | null> {
  const path = resolveUiSkin(resource.data.ui?.skin).image?.path
  if (!isSkinFilePath(path)) return null
  try {
    const bytes = await files.read(projectPathFrom('', path) ?? path)
    if (isSkinFile(bytes)) return bytesToBase64(bytes)
    console.warn(`[snapshot-capture] "${path}" is no window picture and stays here`)
  } catch (err) {
    console.warn(`[snapshot-capture] window picture "${path}" cannot be read:`, err)
  }
  return null
}

/**
 * One sprite-set entry: the descriptor and its picture, base64. A picture that
 * cannot be read, or lies outside the project, stays here: the other side then
 * has one picture too few instead of no game at all.
 */
async function captureSpriteSet(
  files: ProjectFiles,
  { data, ...ref }: { id: string; path: string; data: SpriteSetData },
): Promise<ProjectSnapshot['spriteSets'][number]> {
  const path = data.image?.path
  // Inside the descriptor, or on the web: there is no file to send.
  if (!path || /^(data|https?):/i.test(path)) return { path: ref.path, data, images: [] }
  const inside = projectPathFrom(snapshotDirname(ref.path), path)
  if (!inside) return { path: ref.path, data: withoutPicture(data), images: [] }
  // The receiver takes a picture only beside or below its descriptor.
  if (!isProjectRelativePath(path)) return { path: ref.path, data, images: [] }
  try {
    const base64 = bytesToBase64(await files.read(inside))
    return { path: ref.path, data, images: [{ path, base64 }] }
  } catch (err) {
    console.warn(`[snapshot-capture] the picture "${path}" of "${ref.id}" cannot be read:`, err)
    return { path: ref.path, data, images: [] }
  }
}

/** The receiver refuses a game that names a path outside, so only the name of the file is left. */
function withoutPicture(data: SpriteSetData): SpriteSetData {
  if (!data.image) return data
  console.warn(`[snapshot-capture] "${data.image.path}" is outside the project folder and stays here`)
  return {
    ...data,
    image: { ...data.image, path: getFilename(data.image.path).replaceAll(/[\\:%]/g, '_') || 'missing.png' },
  }
}
