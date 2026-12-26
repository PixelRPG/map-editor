import GLib from '@girs/glib-2.0'

import { fileExists, readBinaryFile, writeJsonFile } from './file-io.ts'
import { gameIdOf } from './game-id.ts'
import { generateRoomId } from './relay-signalling.ts'

/** `shown`: it stood in the lists nearby, where everybody could read it. `friends`: who was in it last. */
type Entry = readonly [game: string, code: string, shown?: boolean, friends?: readonly string[]]

const CODE = /^[a-z0-9]{8}$/
/** Enough for every game somebody really shares. */
const MAX_CODES = 50

/**
 * The code each game of this person is shared with, in
 * `$XDG_DATA_HOME/pixelrpg-maker/sharing-codes.json`. It outlives the app, so
 * that friends find back in after a crash or a break. “Stop sharing” ends it, and
 * so does hiding a game whose code everybody nearby could read.
 */
export class SharingCodes {
  constructor(
    private readonly file = () =>
      GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg-maker', 'sharing-codes.json']),
  ) {}

  /** The code of the game in this project file: the one from before, else a new one. `shown`: nearby, for everybody. */
  codeFor(projectFile: string, shown: boolean): string {
    const game = keyOf(projectFile)
    const known = this.read()
    const before = known.find(([id, , wasShown]) => id === game && (shown || !wasShown))?.[1]
    const code = before ?? generateRoomId()
    this.write([[game, code, shown], ...known.filter(([id]) => id !== game)])
    return code
  }

  /** The game is shared already, and from now on everybody nearby can read its code. */
  shown(projectFile: string): void {
    const game = keyOf(projectFile)
    this.write(this.read().map((entry) => (entry[0] === game ? [game, entry[1], true, entry[3] ?? []] : entry)))
  }

  /** These build in the shared game now. Kept for the next start, should the app or the line break. */
  withFriends(projectFile: string, friends: readonly string[]): void {
    const game = keyOf(projectFile)
    this.write(this.read().map((entry) => (entry[0] === game ? [game, entry[1], entry[2] ?? true, friends] : entry)))
  }

  /** Who was in the game when the sharing ended and nobody had ended it. Answers once: to be asked again each time is a bother. */
  takeFriends(projectFile: string): readonly string[] {
    const game = keyOf(projectFile)
    const friends = this.read().find(([id]) => id === game)?.[3]
    if (!Array.isArray(friends) || friends.length === 0) return []
    this.withFriends(projectFile, [])
    return friends.filter((name) => typeof name === 'string')
  }

  /** Whoever has the code of this game has it no longer. */
  forget(projectFile: string): void {
    const game = keyOf(projectFile)
    this.write(this.read().filter(([id]) => id !== game))
  }

  private read(): Entry[] {
    if (!fileExists(this.file())) return []
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(readBinaryFile(this.file()) ?? undefined))
      return Array.isArray(parsed) ? parsed.filter(isEntry) : []
    } catch (error) {
      console.warn('[sharing-codes] the list is damaged; every game gets a new code:', error)
      return []
    }
  }

  private write(entries: readonly Entry[]): void {
    writeJsonFile(this.file(), entries.slice(0, MAX_CODES))
  }
}

/** The folder where the disk cannot say more. */
function keyOf(projectFile: string): string {
  const folder = GLib.path_get_dirname(projectFile)
  return gameIdOf(folder) ?? folder
}

function isEntry(value: unknown): value is Entry {
  return Array.isArray(value) && typeof value[0] === 'string' && CODE.test(String(value[1]))
}
