import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { MapFormat } from '@pixelrpg/engine'

import { DAY_MS, type DeletedMap, type DeletedMapsDisk, KEPT_DAYS } from './deleted-maps.ts'
import { deleteFile, writeTextFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'

/** Beside the other things kept of a game, see {@link KeptGames}. */
const FOLDER = 'deleted-maps'

const inFolder = (dir: string) => GLib.build_filenamev([dir, FOLDER])

/** Where they were filed by the path of the game, before a game was known by more than that. */
const byPathRoot = () => GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', FOLDER])

const checksum = (text: string) => GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, text, -1) ?? ''

/** The id is only in the file: a peer chose it, and here it would be a name in a folder. */
const fileOf = (dir: string, mapId: string) =>
  GLib.build_filenamev([inFolder(dir), `${checksum(mapId).slice(0, 16)}.json`])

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

function dropOld(dir: string, now: number): void {
  const files = entriesOf(dir)
  const old = files.filter((file) => now - file.get_attribute_uint64('time::modified') * 1000 > KEPT_DAYS * DAY_MS)
  for (const file of old) deleteFile(GLib.build_filenamev([dir, file.get_name()]))
  if (old.length === files.length) GLib.rmdir(dir)
}

function readMaps(dir: string): DeletedMap[] {
  return entriesOf(dir).flatMap((file) => readMap(GLib.build_filenamev([dir, file.get_name()])) ?? [])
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

export function deletedMapsDisk(kept = new KeptGames(), byPath = byPathRoot): DeletedMapsDisk {
  const write = (projectPath: string, map: DeletedMap): boolean => {
    const dir = kept.claim(projectPath)
    return dir !== null && writeTextFile(fileOf(dir, map.reference.id), JSON.stringify(map))
  }

  /** Take over what was filed by the path of the game. */
  const adopt = (projectPath: string): void => {
    const old = GLib.build_filenamev([byPath(), checksum(GLib.path_get_dirname(projectPath)).slice(0, 16)])
    if (!GLib.file_test(old, GLib.FileTest.IS_DIR)) return
    // A new game can get the folder of one that went to the bin.
    const made = madeAt(projectPath)
    const own = readMaps(old).filter(({ deletedAt }) => deletedAt >= made)
    if (!own.every((map) => write(projectPath, map))) return
    for (const file of entriesOf(old)) deleteFile(GLib.build_filenamev([old, file.get_name()]))
    GLib.rmdir(old)
  }

  return {
    read(projectPath, now) {
      try {
        for (const file of entriesOf(byPath())) dropOld(GLib.build_filenamev([byPath(), file.get_name()]), now)
        for (const dir of kept.all()) dropOld(inFolder(dir), now)
        adopt(projectPath)
        const dir = kept.find(projectPath)
        return dir ? readMaps(inFolder(dir)) : []
      } catch (error) {
        console.warn('[DeletedMaps] Could not read the deleted maps:', error)
        return []
      }
    },
    write: (projectPath, map) => void write(projectPath, map),
    remove(projectPath, mapId) {
      const dir = kept.find(projectPath)
      if (dir) deleteFile(fileOf(dir, mapId))
    },
  }
}
