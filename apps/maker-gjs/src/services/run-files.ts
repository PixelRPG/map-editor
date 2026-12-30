import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { readBinaryFile } from './file-io.ts'
import type { RunFiles, RunNames } from './run-keeper.ts'
import { type SaveFileOps, saveFileOps } from './save-file-ops.ts'

const runsFolder = () => GLib.build_filenamev([GLib.get_user_state_dir(), 'pixelrpg-maker', 'runs'])

/** Good for a folder and for a part of a D-Bus name, which may not begin with a digit. */
export const newRunId = (): string => `r${GLib.uuid_string_random().replaceAll('-', '')}`
const isRunId = (name: string): boolean => /^r[0-9a-f]{32}$/.test(name)

/** Runs on the disk, a folder for each that only this user can look into. */
export class RunFilesOnDisk implements RunFiles {
  constructor(
    private readonly folder: () => string = runsFolder,
    private readonly files: SaveFileOps = saveFileOps,
  ) {}

  async ids(): Promise<readonly string[]> {
    return namesIn(this.folder()).filter(isRunId)
  }

  read(id: string, name: string): Promise<string | null> {
    return this.files.read(this.path(id, name))
  }

  /** Beside the one that is there, and then in its place: whatever happens meanwhile, one of the two is whole. */
  async write(id: string, name: string, text: string): Promise<void> {
    const path = this.path(id, name)
    const aside = `${path}.part`
    await this.files.remove(aside)
    await this.files.writeFlushed(aside, text, true)
    await this.files.rename(aside, path)
  }

  async remove(id: string): Promise<void> {
    for (const name of namesIn(this.path(id))) await this.files.remove(this.path(id, name))
    await this.files.remove(this.path(id))
  }

  private path(id: string, ...name: string[]): string {
    return GLib.build_filenamev([this.folder(), id, ...name])
  }
}

function namesIn(folder: string): string[] {
  const names: string[] = []
  try {
    const found = Gio.File.new_for_path(folder).enumerate_children(
      'standard::name',
      Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
      null,
    )
    for (let info = found.next_file(null); info; info = found.next_file(null)) names.push(info.get_name())
    found.close(null)
  } catch (error) {
    const isNotThere = error instanceof GLib.Error && error.matches(Gio.io_error_quark(), Gio.IOErrorEnum.NOT_FOUND)
    if (!isNotThere) console.warn('[run-files] nobody can look into the folder of the runs:', error)
  }
  return names
}

/** `RequestName`: ours or not, and no waiting for it. */
const DO_NOT_QUEUE = 4
const PRIMARY_OWNER = 1
const ALREADY_OWNER = 4
const BUS_MS = 2_000

/** A name on the session bus for each run that is on. The bus takes it back when the app is gone, killed or not. */
export class RunNamesOnBus implements RunNames {
  constructor(
    /** The names are below it, or the sandbox would not let the app have them. The same for every instance. */
    private readonly appId: string,
    private readonly bus: () => Gio.DBusConnection = () => Gio.DBus.session,
  ) {}

  async claim(id: string): Promise<boolean> {
    try {
      const answer = await this.ask('RequestName', new GLib.Variant('(su)', [this.nameOf(id), DO_NOT_QUEUE]))
      return answer === PRIMARY_OWNER || answer === ALREADY_OWNER
    } catch (error) {
      console.warn('[run-files] no name for the run:', error)
      return false
    }
  }

  async release(id: string): Promise<void> {
    await this.ask('ReleaseName', new GLib.Variant('(s)', [this.nameOf(id)])).catch(() => undefined)
  }

  async isTaken(id: string): Promise<boolean> {
    try {
      return (await this.ask('NameHasOwner', new GLib.Variant('(s)', [this.nameOf(id)]))) !== false
    } catch (error) {
      console.warn('[run-files] nobody knows whether a run is on:', error)
      return true
    }
  }

  private nameOf(id: string): string {
    return `${this.appId}.run.${id}`
  }

  private ask(method: string, parameters: GLib.Variant): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const name = 'org.freedesktop.DBus'
      const flags = Gio.DBusCallFlags.NONE
      const bus = this.bus()
      bus.call(name, '/org/freedesktop/DBus', name, method, parameters, null, flags, BUS_MS, null, (_, result) => {
        try {
          resolve((bus.call_finish(result).deepUnpack() as unknown[])[0])
        } catch (error) {
          reject(error)
        }
      })
    })
  }
}

/** The id of the game in a project file, `null` when none is there. */
export async function gameAt(path: string): Promise<string | null> {
  if (!Gio.File.new_for_path(path).query_exists(null)) return null
  try {
    const { id } = JSON.parse(new TextDecoder().decode(readBinaryFile(path) ?? undefined)) as { id?: unknown }
    return typeof id === 'string' ? id : null
  } catch {
    return null
  }
}
