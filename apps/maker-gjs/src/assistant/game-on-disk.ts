import GLib from '@girs/glib-2.0'

import { FolderDigest } from '../services/folder-digest.ts'
import { GameHolds, type Refused } from '../services/game-holds.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { ProjectStore } from '../services/project-store.ts'
import { DEFAULT_PROJECT_STORE_IO, type ProjectStoreIo } from '../services/project-store-persistence.ts'
import { Refusal } from './tool.ts'

const WHY: Readonly<Record<Refused, string>> = {
  open:
    'The game is open in the maker on this computer. What is changed from here would be lost there. ' +
    'Ask for it to be closed: going back to the list of games is enough. Then call again. Papers stay as they are.',
  busy: 'Another assistant is changing this game. Papers stay as they are; call again in a moment.',
  unknown:
    'Nobody here can tell whether the game is open in the maker, and what is changed would be lost then: ' +
    'this program has no connection to the session bus (DBUS_SESSION_BUS_ADDRESS). Papers stay as they are.',
}

/**
 * The game an assistant works on, while the person may open it in the app at any
 * moment. Nothing is written but in {@link change}, and what the tools see is
 * what is in the folder: the app may have changed it since the last call.
 */
export class GameOnDisk {
  private current: ProjectStore | null = null
  private mayWrite = false
  private readonly digest = new FolderDigest()
  private seen: string | null = null

  constructor(
    readonly path: string,
    private readonly holds: GameHolds = new GameHolds(),
  ) {}

  /** The game as it was read last. {@link refresh} comes first. */
  get store(): ProjectStore {
    if (!this.current) throw new Error('The game was not read yet')
    return this.current
  }

  /** Reads the game again if something in its folder is not as it was. */
  async refresh(): Promise<void> {
    const now = this.digest.of(GLib.path_get_dirname(this.path))
    if (this.current && now !== null && now === this.seen) return
    await this.read()
    this.seen = now
  }

  /** Runs `work` on the game as it is in the folder now, with the app kept out until it is done. */
  async change<T>(work: () => Promise<T>): Promise<T> {
    const outcome = await this.holds.write(this.path, async () => {
      this.mayWrite = true
      try {
        // Also when nothing changed: what an old game gets when it is opened is written only here.
        await this.read()
        return await work()
      } finally {
        this.mayWrite = false
        this.seen = this.digest.of(GLib.path_get_dirname(this.path))
      }
    })
    if (typeof outcome === 'string') throw new Refusal(WHY[outcome])
    return outcome.done
  }

  private async read(): Promise<void> {
    const project = await loadProjectAsAtlas(this.path)
    if (!project.resource.data) throw new Error(`The game at ${this.path} cannot be read.`)
    const store = new ProjectStore(this.guarded(DEFAULT_PROJECT_STORE_IO))
    store.setProject(project)
    this.current = store
  }

  private guarded(io: ProjectStoreIo): ProjectStoreIo {
    const only = <A extends unknown[]>(write: (...args: A) => boolean) => {
      return (...args: A) => this.mayWrite && write(...args)
    }
    return {
      ...io,
      writeText: only(io.writeText),
      writeBinary: only(io.writeBinary),
      copy: only(io.copy),
      remove: only(io.remove),
      addInFolder: only(io.addInFolder),
    }
  }
}
