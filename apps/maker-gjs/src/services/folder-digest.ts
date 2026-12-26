import { createHash } from 'node:crypto'

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/** Tells them from the ones older apps wrote, see {@link oldDigestOf}. */
const PREFIX = 'files:'
const SLICE_BYTES = 256 * 1024
/** So long the window may stand still; then it gets a turn. */
const TURN_US = 6_000
/** A disk notes the time in steps: what was written only now can change once more under the same time. */
const SETTLED_US = 20_000

interface FoundFile {
  name: string
  /** Another one after each change: size, inode and the time of the change. */
  stamp: string
  changedAt: number
}

/**
 * What is in all files of a folder, in one checksum. It is asked for again and
 * again while two people build, and a game can have 60 MB of recordings, so a
 * file that did not change since is not read again.
 */
export class FolderDigest {
  private known = new Map<string, { stamp: string; hash: string }>()

  /** Now, in one go. `null` when a file cannot be read. */
  of(folder: string): string | null {
    const steps = this.steps(folder)
    for (;;) {
      const step = steps.next()
      if (step.done) return step.value
    }
  }

  /**
   * What is in the folder at this moment, read bit by bit so that the window
   * goes on. `null` also when a file changed before it was read.
   */
  async later(folder: string): Promise<string | null> {
    const steps = this.steps(folder)
    for (;;) {
      const turn = GLib.get_monotonic_time() + TURN_US
      do {
        const step = steps.next()
        if (step.done) return step.value
      } while (GLib.get_monotonic_time() < turn)
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }

  private *steps(folder: string): Generator<void, string | null> {
    try {
      const known = new Map<string, { stamp: string; hash: string }>()
      const all = createHash('sha256')
      const files = filesBelow(folder).sort((a, b) => (a.name < b.name ? -1 : 1))
      for (const { name, stamp, changedAt } of files) {
        const path = GLib.build_filenamev([folder, name])
        const before = this.known.get(path)
        let hash = before?.stamp === stamp ? before.hash : null
        if (hash === null) {
          hash = yield* hashOf(path)
          const info = Gio.File.new_for_path(path).query_info(ASKED, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
          if (stampOf(info) !== stamp) return null
          if (GLib.get_real_time() - changedAt > SETTLED_US) known.set(path, { stamp, hash })
        } else known.set(path, { stamp, hash })
        all.update(JSON.stringify([name, hash]))
      }
      this.known = known
      return `${PREFIX}${all.digest('hex')}`
    } catch (error) {
      console.warn(`[folder-digest] ${folder} cannot be read:`, error)
      return null
    }
  }

  /** Whether the folder has in it what `digest` says, also one of an older app. */
  fits(folder: string, digest: string): boolean {
    return digest !== '' && digest === (digest.startsWith(PREFIX) ? this.of(folder) : oldDigestOf(folder))
  }
}

/** All bytes one after the other, as apps wrote it down that read everything each time. */
function oldDigestOf(folder: string): string | null {
  const hash = createHash('sha256')
  try {
    const names = filesBelow(folder).map(({ name }) => name)
    for (const name of names.sort()) {
      const [, bytes] = Gio.File.new_for_path(GLib.build_filenamev([folder, name])).load_contents(null)
      hash.update(JSON.stringify([name, bytes.length])).update(bytes)
    }
    return hash.digest('hex')
  } catch (error) {
    console.warn(`[folder-digest] ${folder} cannot be read:`, error)
    return null
  }
}

function* hashOf(path: string): Generator<void, string> {
  const hash = createHash('sha256')
  const stream = Gio.File.new_for_path(path).read(null)
  try {
    for (;;) {
      const bytes = stream.read_bytes(SLICE_BYTES, null).toArray()
      if (bytes.length === 0) return hash.digest('hex')
      hash.update(bytes)
      yield
    }
  } finally {
    stream.close(null)
  }
}

const ASKED = 'standard::name,standard::type,standard::size,time::changed,time::changed-usec,unix::inode'

/** The time of the change, not of the content: a program can set that one back. */
function changedAt(info: Gio.FileInfo): number {
  return info.get_attribute_uint64('time::changed') * 1_000_000 + info.get_attribute_uint32('time::changed-usec')
}

function stampOf(info: Gio.FileInfo): string {
  return `${info.get_size()};${info.get_attribute_uint64('unix::inode')};${changedAt(info)}`
}

function filesBelow(folder: string, prefix = ''): FoundFile[] {
  const entries = Gio.File.new_for_path(GLib.build_filenamev([folder, prefix])).enumerate_children(
    ASKED,
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
    null,
  )
  const files: FoundFile[] = []
  for (let info = entries.next_file(null); info !== null; info = entries.next_file(null)) {
    const name = prefix ? `${prefix}/${info.get_name()}` : info.get_name()
    if (info.get_file_type() === Gio.FileType.DIRECTORY) files.push(...filesBelow(folder, name))
    else files.push({ name, stamp: stampOf(info), changedAt: changedAt(info) })
  }
  entries.close(null)
  return files
}
