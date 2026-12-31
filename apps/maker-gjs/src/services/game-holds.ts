import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/** Names a program has for as long as it runs. A crash gives them back, so none is ever left behind. */
export interface BusNames {
  /** `true` once this program has it. With `isPatient` it waits in line behind another one and gets it later. */
  own(name: string, isPatient?: boolean): boolean
  release(name: string): void
  isTakenByOther(name: string): boolean
}

/** Why nobody but the app may write now: it has the game open, somebody else writes, or there is nobody to ask. */
export type Refused = 'open' | 'busy' | 'unknown'

/** One write takes about a second. */
const LIMIT_MS = 10_000
const ASK_AGAIN_MS = 50

/**
 * Keeps two programs from writing to one game. The app has a game in memory while
 * it is open and writes that over whatever is in the folder, so another program
 * may write only while the game is not open, and the app may read it only while
 * nobody writes. Each says what it does first and looks at the other one then:
 * whoever comes at the same moment is seen by at least one of them.
 */
export class GameHolds {
  /** How often this program has each name: a game is opened anew before the old one is let go. */
  private readonly held = new Map<string, number>()

  constructor(
    private readonly names: () => BusNames | null = sessionNames,
    private readonly limitMs = LIMIT_MS,
  ) {}

  /**
   * Before the app reads a game: answers how to let go of it, `null` while
   * somebody else still writes to it. A bus that fails counts as none, for a
   * person must get at their game.
   */
  async open(projectPath: string): Promise<(() => void) | null> {
    const [names, game] = [this.names(), busNameOf(projectPath)]
    if (!names || !game) return () => {}
    const letGo = this.count(names, `${game}.Open`)
    try {
      names.own(`${game}.Open`, true)
      if (await this.comesTrue(() => !names.isTakenByOther(`${game}.Writing`))) return letGo
    } catch (error) {
      console.warn('[GameHolds] The session bus failed, so the game opens without it:', error)
      return letGo
    }
    letGo()
    return null
  }

  /** Does `work` while the app cannot open the game, or says why it did not. */
  async write<T>(projectPath: string, work: () => Promise<T>): Promise<{ readonly done: T } | Refused> {
    const [names, game] = [this.names(), busNameOf(projectPath)]
    if (!names || !game) return 'unknown'
    try {
      return (await this.refusal(names, game)) ?? { done: await work() }
    } finally {
      release(names, `${game}.Writing`)
    }
  }

  private async refusal(names: BusNames, game: string): Promise<Refused | null> {
    try {
      if (!(await this.comesTrue(() => names.own(`${game}.Writing`)))) return 'busy'
      return names.isTakenByOther(`${game}.Open`) ? 'open' : null
    } catch (error) {
      console.warn('[GameHolds] The session bus failed, so nothing is written:', error)
      return 'unknown'
    }
  }

  /** One more who has `name`. Answers how to take that back; the last one gives the name back. */
  private count(names: BusNames, name: string): () => void {
    this.held.set(name, (this.held.get(name) ?? 0) + 1)
    let isLetGo = false
    return () => {
      if (isLetGo) return
      isLetGo = true
      const left = (this.held.get(name) ?? 1) - 1
      this.held.set(name, left)
      if (left === 0) release(names, name)
    }
  }

  private async comesTrue(isSo: () => boolean): Promise<boolean> {
    const end = Date.now() + this.limitMs
    while (!isSo()) {
      if (Date.now() >= end) return false
      await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_MS))
    }
    return true
  }
}

/** Never throws: a name that cannot be given back must not keep a game from closing. */
function release(names: BusNames, name: string): void {
  try {
    names.release(name)
  } catch (error) {
    console.warn('[GameHolds] The session bus did not take a name back:', error)
  }
}

/** The name on the bus of whoever has this game open. */
export function openNameOf(projectPath: string): string | null {
  const game = busNameOf(projectPath)
  return game && `${game}.Open`
}

/** Below the id of the app, where a Flatpak may have names. The folder and not its path: that can be a link. */
function busNameOf(projectPath: string): string | null {
  try {
    const folder = Gio.File.new_for_path(GLib.path_get_dirname(projectPath))
    const id = folder.query_info('id::file', Gio.FileQueryInfoFlags.NONE, null).get_attribute_string('id::file')
    return id && `org.pixelrpg.maker.Game.g${GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, id, -1)}`
  } catch {
    return null
  }
}

function sessionNames(): BusNames | null {
  try {
    return busNames(Gio.bus_get_sync(Gio.BusType.SESSION, null))
  } catch {
    return null
  }
}

const DO_NOT_QUEUE = 4
const PRIMARY_OWNER = 1
const ALREADY_OWNER = 4

/** The names of one connection to a bus. */
export function busNames(bus: Gio.DBusConnection): BusNames {
  const ask = (method: string, input: GLib.Variant): unknown => {
    const to = 'org.freedesktop.DBus'
    const { NONE } = Gio.DBusCallFlags
    const answer = bus.call_sync(to, '/org/freedesktop/DBus', to, method, input, null, NONE, 2_000, null)
    return (answer.deepUnpack() as unknown[])[0]
  }
  const one = (name: string) => new GLib.Variant('(s)', [name])
  return {
    own(name, isPatient = false) {
      const answer = ask('RequestName', new GLib.Variant('(su)', [name, isPatient ? 0 : DO_NOT_QUEUE]))
      return answer === PRIMARY_OWNER || answer === ALREADY_OWNER
    },
    release: (name) => void ask('ReleaseName', one(name)),
    isTakenByOther: (name) =>
      ask('NameHasOwner', one(name)) === true && ask('GetNameOwner', one(name)) !== bus.get_unique_name(),
  }
}
