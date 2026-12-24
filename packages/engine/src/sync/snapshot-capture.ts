import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import { isSkinFile, isSkinFilePath } from '../services/skin-file.ts'
import { resolveUiSkin } from '../services/ui-skin.ts'
import { bytesToBase64 } from '../utils/base64.ts'
import { loadBinaryFile } from '../utils/file.ts'
import { isAbsoluteOrUrl, joinPaths } from '../utils/url.ts'
import { PROJECT_SNAPSHOT_VERSION, type ProjectSnapshot } from './project-snapshot.ts'

/**
 * Host side of the project-snapshot exchange: read the open project into the
 * wire shape a joiner can write to disk.
 */

/**
 * Capture the current project state as a {@link ProjectSnapshot}. Needs no
 * engine, so a host can be joined from any page. With one, the caller first
 * brings its painted tiles into the data (`Engine.releaseMap`).
 *
 * Read-only. The returned object holds references to the live data; copy
 * before mutating.
 */
export async function captureProjectSnapshot(resource: GameProjectResource): Promise<ProjectSnapshot> {
  const project = resource.data
  const maps: ProjectSnapshot['maps'] = []
  for (const ref of project.maps) {
    const mapResource = await resource.loadMap(ref.id)
    maps.push({ path: ref.path, data: mapResource.mapData })
  }

  const spriteSets: ProjectSnapshot['spriteSets'] = []
  for (const ref of project.spriteSets) {
    spriteSets.push(await captureSpriteSet(resource, ref))
  }

  const skinPicture = await captureSkinPicture(resource)
  return {
    version: PROJECT_SNAPSHOT_VERSION,
    projectFilename: 'game-project.json',
    project,
    maps,
    spriteSets,
    ...(skinPicture ? { skinPicture } : {}),
  }
}

/** The project's own window picture, or nothing when a run cannot draw from it here either. */
async function captureSkinPicture(resource: GameProjectResource): Promise<string | null> {
  const path = resolveUiSkin(resource.data.ui?.skin).image?.path
  if (!isSkinFilePath(path)) return null
  try {
    const bytes = await loadBinaryFile(resource.resolvePath(path))
    if (isSkinFile(bytes)) return bytesToBase64(bytes)
    console.warn(`[snapshot-capture] "${path}" is no window picture and stays here`)
  } catch (err) {
    console.warn(`[snapshot-capture] window picture "${path}" cannot be read:`, err)
  }
  return null
}

/**
 * One sprite-set entry: the JSON descriptor plus the referenced PNG,
 * base64-encoded inline.
 *
 * Every entry in `project.spriteSets[]` MUST resolve through the
 * resource map — a missing one means the host hasn't loaded its own
 * project (sprite-sets load eagerly at project-open time) and shipping
 * the snapshot would leave the joiner with broken sandbox references.
 *
 * Without the binary, the joiner's sandbox has the descriptor but no
 * pixels — the 2026-06-01 hand-test surfaced this as a hang on the
 * joiner (Excalibur's `ImageSource.load()` plus GdkPixbuf's SVG-fallback
 * path on the 404 body). `data:` / `http(s)://` / `file://` refs are
 * skipped: the bytes are already inside the JSON (the engine-bundled
 * scientist sprite) or reachable over the network from any peer.
 */
async function captureSpriteSet(
  resource: GameProjectResource,
  ref: { id: string; path: string },
): Promise<ProjectSnapshot['spriteSets'][number]> {
  const spriteSetResource = resource.spriteSets.get(ref.id)
  if (!spriteSetResource) {
    throw new Error(
      `captureProjectSnapshot: sprite-set "${ref.id}" referenced by project but not loaded — ` +
        `call engine.loadProject(...) first or check the project file for stale references.`,
    )
  }
  const data = spriteSetResource.data
  const images: Array<{ path: string; base64: string }> = []
  if (data.image && !isAbsoluteOrUrl(data.image.path)) {
    const imageDiskPath = joinPaths(spriteSetResource.imageBasePath, data.image.path)
    try {
      const bytes = await loadBinaryFile(imageDiskPath)
      images.push({ path: data.image.path, base64: bytesToBase64(bytes) })
    } catch (err) {
      // Fatal for the snapshot — the joiner cannot render this sprite-set
      // without the bytes. A typed error lets the host-side
      // `respondToRequest` decline cleanly (timeout on the joiner) rather
      // than ship a half-state snapshot.
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(
        `captureProjectSnapshot: failed to read sprite-set image "${imageDiskPath}" for sprite-set "${ref.id}": ${msg}`,
      )
    }
  }
  return { path: ref.path, data, images }
}
