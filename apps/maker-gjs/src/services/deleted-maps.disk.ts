import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { MapFormat } from '@pixelrpg/engine'

import { DAY_MS, type DeletedMap, type DeletedMapsDisk, KEPT_DAYS } from './deleted-maps.ts'
import { deleteFile, writeTextFile } from './file-io.ts'

/** The data of the app and not its cache: a cleaner that empties caches would take somebody's work. */
const root = () => GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', 'deleted-maps'])

function folderOf(projectPath: string): string {
  const game = GLib.path_get_dirname(projectPath)
  const mark = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, game, -1)?.slice(0, 16) ?? ''
  return GLib.build_filenamev([root(), mark])
}

/** The id is only in the file: a peer chose it, and here it would be a name in a folder. */
function fileOf(projectPath: string, mapId: string): string {
  const mark = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, mapId, -1)?.slice(0, 16) ?? ''
  return GLib.build_filenamev([folderOf(projectPath), `${mark}.json`])
}

function entriesOf(dir: string): Gio.FileInfo[] {
  if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return []
  const list = Gio.File.new_for_path(dir).enumerate_children(
    'standard::name,time::modified',
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
    null,
  )
  const infos: Gio.FileInfo[] = []
  for (let info = list.next_file(null); info; info = list.next_file(null)) infos.push(info)
  list.close(null)
  return infos
}

function dropOld(now: number): void {
  for (const game of entriesOf(root())) {
    const dir = GLib.build_filenamev([root(), game.get_name()])
    const files = entriesOf(dir)
    const old = files.filter((file) => now - file.get_attribute_uint64('time::modified') * 1000 > KEPT_DAYS * DAY_MS)
    for (const file of old) deleteFile(GLib.build_filenamev([dir, file.get_name()]))
    if (old.length === files.length) GLib.rmdir(dir)
  }
}

function readMap(path: string): DeletedMap | null {
  try {
    const [, bytes] = GLib.file_get_contents(path)
    const kept = JSON.parse(new TextDecoder().decode(bytes)) as DeletedMap
    const mapData = MapFormat.deserialize(JSON.stringify(kept.mapData))
    return kept.reference.id === mapData.id && Number.isFinite(kept.deletedAt) ? { ...kept, mapData } : null
  } catch (error) {
    console.warn('[DeletedMaps] Could not read a deleted map:', error)
    return null
  }
}

/** When the folder of the game was made, in ms; 0 where the file system does not say. */
function madeAt(projectPath: string): number {
  try {
    const folder = Gio.File.new_for_path(GLib.path_get_dirname(projectPath))
    const info = folder.query_info('time::created', Gio.FileQueryInfoFlags.NONE, null)
    return info.get_attribute_uint64('time::created') * 1000
  } catch {
    return 0
  }
}

export const DELETED_MAPS_DISK: DeletedMapsDisk = {
  read(projectPath, now) {
    try {
      dropOld(now)
      // A new game can get the folder of one that went to the bin.
      const made = madeAt(projectPath)
      const dir = folderOf(projectPath)
      return entriesOf(dir)
        .flatMap((file) => readMap(GLib.build_filenamev([dir, file.get_name()])) ?? [])
        .filter(({ deletedAt }) => deletedAt >= made)
    } catch (error) {
      console.warn('[DeletedMaps] Could not read the deleted maps:', error)
      return []
    }
  },
  write: (projectPath, map) => void writeTextFile(fileOf(projectPath, map.reference.id), JSON.stringify(map)),
  remove: (projectPath, mapId) => void deleteFile(fileOf(projectPath, mapId)),
}
