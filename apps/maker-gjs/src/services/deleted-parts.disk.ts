import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { MapFormat } from '@pixelrpg/engine'

import { DAY_MS, type DeletedPart, type DeletedPartsDisk, KEPT_DAYS, partId, type PartKind } from './deleted-parts.ts'
import { deleteFile, readBinaryFile, writeBinaryFile, writeTextFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'

/** Beside the other things kept of a game, see {@link KeptGames}. Named when only maps were kept: they are still found here. */
const FOLDER = 'deleted-maps'

/** What one game may take, pictures too. A big map is about 3 MB, a sheet with its picture mostly less than 1 MB, a person or a thing 2 KB. */
const MAX_BYTES = 50 * 1024 * 1024

const inFolder = (dir: string) => GLib.build_filenamev([dir, FOLDER])

/** Where maps were filed by the path of the game, before a game was known by more than that. */
const byPathRoot = () => GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', FOLDER])

const checksum = (text: string) => GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, text, -1) ?? ''

/** The id is only in the file: a peer chose it, and here it would be a name in a folder. */
const fileOf = (dir: string, kind: PartKind, id: string) =>
  GLib.build_filenamev([inFolder(dir), `${checksum(kind === 'map' ? id : `${kind}/${id}`).slice(0, 16)}.json`])

const PICTURE = '.picture'

/** The picture of what is in `file`. */
const pictureBeside = (file: string) => file.replace(/\.json$/, PICTURE)

interface KeptFile {
  readonly path: string
  readonly size: number
  readonly modifiedAt: number
}

function filesIn(dir: string): KeptFile[] {
  if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return []
  const list = Gio.File.new_for_path(dir).enumerate_children(
    'standard::name,standard::size,time::modified,time::modified-usec',
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
    null,
  )
  const files: KeptFile[] = []
  for (let info = list.next_file(null); info; info = list.next_file(null)) {
    files.push({
      path: GLib.build_filenamev([dir, info.get_name()]),
      size: info.get_size(),
      modifiedAt:
        info.get_attribute_uint64('time::modified') * 1000 + info.get_attribute_uint32('time::modified-usec') / 1000,
    })
  }
  list.close(null)
  return files
}

/** One deleted thing on the disk: its file, and its picture when it has one. */
interface Entry {
  /** Its file, also when only a picture is there: the app stopped in between. */
  readonly path: string
  readonly size: number
  readonly modifiedAt: number
}

function entriesOf(dir: string): Entry[] {
  const entries = new Map<string, Entry>()
  for (const file of filesIn(dir)) {
    const path = file.path.endsWith(PICTURE) ? `${file.path.slice(0, -PICTURE.length)}.json` : file.path
    const other = entries.get(path)
    entries.set(path, {
      path,
      size: file.size + (other?.size ?? 0),
      modifiedAt: Math.max(file.modifiedAt, other?.modifiedAt ?? 0),
    })
  }
  return [...entries.values()]
}

function setTime(path: string, time: number): void {
  try {
    const file = Gio.File.new_for_path(path)
    const [seconds, micros] = [Math.floor(time / 1000), Math.floor((time % 1000) * 1000)]
    const none = Gio.FileQueryInfoFlags.NONE
    file.set_attribute_uint64('time::modified', seconds, none, null)
    file.set_attribute_uint32('time::modified-usec', micros, none, null)
  } catch (error) {
    console.warn('[DeletedParts] The time of a file cannot be set:', path, error)
  }
}

/** The file first: without it nobody asks for the picture. */
function deleteEntry(path: string): void {
  deleteFile(path)
  deleteFile(pictureBeside(path))
}

function dropOld(dir: string, now: number): void {
  const entries = entriesOf(dir)
  const old = entries.filter(({ modifiedAt }) => now - modifiedAt > KEPT_DAYS * DAY_MS)
  for (const { path } of old) deleteEntry(path)
  if (old.length === entries.length) GLib.rmdir(dir)
}

/** The oldest go until the rest fits; the one at `justWritten` stays, however big it is. */
function dropTooMany(dir: string, justWritten: string, maxBytes: number): void {
  const entries = entriesOf(dir)
  let bytes = entries.reduce((sum, { size }) => sum + size, 0)
  for (const { path, size } of entries.sort((one, other) => one.modifiedAt - other.modifiedAt)) {
    if (bytes <= maxBytes) return
    if (path === justWritten) continue
    deleteEntry(path)
    bytes -= size
  }
}

function readParts(dir: string): DeletedPart[] {
  return entriesOf(dir).flatMap(({ path }) => readPart(path) ?? [])
}

function readPart(path: string): DeletedPart | null {
  // Only its picture was written.
  if (!GLib.file_test(path, GLib.FileTest.EXISTS)) return null
  try {
    const [, bytes] = GLib.file_get_contents(path)
    // A map from before other things were kept does not say what it is.
    const kept = { kind: 'map', ...JSON.parse(new TextDecoder().decode(bytes)) } as DeletedPart
    if (typeof partId(kept) !== 'string' || !Number.isFinite(kept.deletedAt)) return null
    // Without its picture there is no way back.
    if (kept.kind === 'sheet' && !GLib.file_test(pictureBeside(path), GLib.FileTest.EXISTS)) return null
    if (kept.kind !== 'map') return kept
    const mapData = MapFormat.open(JSON.stringify(kept.mapData))
    return kept.reference.id === mapData.id ? { ...kept, mapData } : null
  } catch (error) {
    console.warn('[DeletedParts] Could not read something deleted:', error)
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

export function deletedPartsDisk(
  kept = new KeptGames(),
  { byPath = byPathRoot, maxBytes = MAX_BYTES } = {},
): DeletedPartsDisk {
  const write = (projectPath: string, part: DeletedPart, picture?: Uint8Array): boolean => {
    const dir = kept.claim(projectPath)
    if (dir === null) return false
    const file = fileOf(dir, part.kind, partId(part))
    const isWritten =
      (!picture || writeBinaryFile(pictureBeside(file), picture)) && writeTextFile(file, JSON.stringify(part))
    // They go by the time of the file, and an edit that came later is no new delete.
    for (const path of picture ? [pictureBeside(file), file] : [file]) setTime(path, part.deletedAt)
    dropTooMany(inFolder(dir), file, maxBytes)
    return isWritten
  }

  /** Take over what was filed by the path of the game. */
  const adopt = (projectPath: string): void => {
    const old = GLib.build_filenamev([byPath(), checksum(GLib.path_get_dirname(projectPath)).slice(0, 16)])
    if (!GLib.file_test(old, GLib.FileTest.IS_DIR)) return
    // A new game can get the folder of one that went to the bin.
    const made = madeAt(projectPath)
    const own = readParts(old).filter(({ deletedAt }) => deletedAt >= made)
    if (!own.every((part) => write(projectPath, part))) return
    for (const { path } of filesIn(old)) deleteFile(path)
    GLib.rmdir(old)
  }

  return {
    read(projectPath, now) {
      try {
        for (const { path } of filesIn(byPath())) dropOld(path, now)
        for (const dir of kept.all()) dropOld(inFolder(dir), now)
        adopt(projectPath)
        const dir = kept.find(projectPath)
        return dir ? readParts(inFolder(dir)) : []
      } catch (error) {
        console.warn('[DeletedParts] Could not read what was deleted:', error)
        return []
      }
    },
    write(projectPath, part, picture) {
      try {
        write(projectPath, part, picture)
      } catch (error) {
        console.warn('[DeletedParts] Could not keep what was deleted:', error)
      }
    },
    readPicture(projectPath, kind, id) {
      const dir = kept.find(projectPath)
      return dir && readBinaryFile(pictureBeside(fileOf(dir, kind, id)))
    },
    remove(projectPath, kind, id) {
      const dir = kept.find(projectPath)
      if (dir) deleteEntry(fileOf(dir, kind, id))
    },
  }
}
