import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { deleteFile, fileExists, namesIn, writeJsonFile } from './file-io.ts'
import { readGameId } from './own-game-files.ts'
import { foldersIn, removeTree } from './project-scaffold.ts'

/** Which game a folder of {@link KeptGames} belongs to. */
interface GameCard {
  /** `GameProjectData.id`. A folder copied by hand has the same one. */
  id: string
  /** Its project file, where it was seen last. */
  path: string
  /** Its folder for the file system: the same after the folder was renamed or moved. */
  folder: string | null
  seenAt: number
}

type KeptGame = GameCard & { dir: string }

const CARD = 'game.json'
/** Which pictures were drawn on, see `DrawnPictures`. Worth something as long as the game is there. */
export const DRAWN_ON = 'drawn-on.json'

/** The data of the app and not its cache: a cleaner that empties caches would take somebody's work. */
const defaultRoot = () => GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', 'kept'])

function folderIdentity(dir: string): string | null {
  try {
    const info = Gio.File.new_for_path(dir).query_info('id::file', Gio.FileQueryInfoFlags.NONE, null)
    return info.get_attribute_string('id::file')
  } catch {
    return null
  }
}

/**
 * One folder for each game with what the app keeps of it: what was deleted from it and
 * how it used to be. With the app and not in the folder of the game, so that
 * who gives a game away gives what is in it, and not what was in it.
 *
 * A game is known by its id and by its folder on this disk, so it may be
 * renamed and moved. The id alone would not do: a folder that somebody copied
 * by hand has the same one, and is a game of its own that begins with nothing
 * kept. The folder alone would not either: a file system may give the place
 * of a deleted folder to the next one, and a move to another disk makes a new one.
 */
export class KeptGames {
  constructor(private readonly root: () => string = defaultRoot) {}

  /** The folder kept for the game with this project file, or `null`. */
  find(projectPath: string): string | null {
    const game = this.recognise(projectPath, readGameId(projectPath))
    if (!game) return null
    const here = folderIdentity(GLib.path_get_dirname(projectPath))
    if (here !== null && (game.path !== projectPath || game.folder !== here)) {
      this.write(game.dir, { id: game.id, path: projectPath, folder: here, seenAt: Date.now() })
    }
    return game.dir
  }

  /** The same, made when there is none yet; `null` when the game cannot be read or nothing can be written. */
  claim(projectPath: string): string | null {
    const found = this.find(projectPath)
    if (found) return found
    const id = readGameId(projectPath)
    if (id === null) return null
    const dir = GLib.build_filenamev([this.root(), GLib.uuid_string_random()])
    const folder = folderIdentity(GLib.path_get_dirname(projectPath))
    return this.write(dir, { id, path: projectPath, folder, seenAt: Date.now() }) ? dir : null
  }

  /** The folders of all games, also of those that are gone. */
  all(): string[] {
    return foldersIn(this.root()).map((name) => GLib.build_filenamev([this.root(), name]))
  }

  /** Forget the games of which nothing is kept any more, and what a deletion that was cut off left. */
  tidy(): void {
    for (const dir of this.all()) {
      const names = namesIn(dir)
      const isOnlyNotes = names.every((name) => name === CARD || name === DRAWN_ON)
      if (!names.includes(CARD) || names.length === 1 || (isOnlyNotes && !this.isThere(dir))) this.drop(dir)
    }
  }

  /** Delete all that is kept in `dir`, a folder that {@link find} gave. */
  drop(dir: string): void {
    // First, so a deletion that is cut off is not taken for a game with half its days.
    deleteFile(GLib.build_filenamev([dir, CARD]))
    removeTree(dir)
  }

  private recognise(projectPath: string, id: string | null): KeptGame | null {
    const here = folderIdentity(GLib.path_get_dirname(projectPath))
    // A torn project file has no id to read. Then the place has to say which game it was.
    const games = this.games().filter((game) => id === null || game.id === id)
    const sameFolder = games.find(({ folder }) => folder !== null && folder === here)
    if (sameFolder || games.length === 0) return sameFolder ?? null
    const free = games.filter((game) => !this.isElsewhere(game, projectPath))
    const samePlace = free.find(({ path }) => path === projectPath)
    if (samePlace || id === null) return samePlace ?? null
    // Moved to another disk. If the game is still where it was, this one is a copy of it.
    return free.filter(({ path }) => readGameId(path) !== id).sort((one, other) => other.seenAt - one.seenAt)[0] ?? null
  }

  /** Whether the folder of `game` lies under another name beside where it was: then it belongs to that one. */
  private isElsewhere(game: GameCard, projectPath: string): boolean {
    if (game.folder === null) return false
    const beside = GLib.path_get_dirname(GLib.path_get_dirname(game.path))
    const mine = GLib.path_get_dirname(projectPath)
    return foldersIn(beside)
      .map((name) => GLib.build_filenamev([beside, name]))
      .some(
        (dir) =>
          dir !== mine &&
          folderIdentity(dir) === game.folder &&
          readGameId(GLib.build_filenamev([dir, GLib.path_get_basename(game.path)])) === game.id,
      )
  }

  private isThere(dir: string): boolean {
    return this.games().some((game) => game.dir === dir && fileExists(game.path))
  }

  private games(): KeptGame[] {
    return this.all().flatMap((dir) => {
      try {
        const text = new TextDecoder().decode(GLib.file_get_contents(GLib.build_filenamev([dir, CARD]))[1])
        const { id, path, folder, seenAt } = JSON.parse(text) as GameCard
        return typeof id === 'string' && typeof path === 'string' ? [{ id, path, folder, seenAt, dir }] : []
      } catch {
        return []
      }
    })
  }

  private write(dir: string, card: GameCard): boolean {
    return writeJsonFile(GLib.build_filenamev([dir, CARD]), card)
  }
}
