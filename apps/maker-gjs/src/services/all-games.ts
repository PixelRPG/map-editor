/**
 * Every game of a person, read from the folders and not only from the list of
 * recent ones, which forgets: the games folder, the copies of shared games,
 * and what was opened from somewhere else.
 */

import GLib from '@girs/glib-2.0'

import { GAMES_FOLDER } from './new-game-folder.ts'
import { documentsDir, fileIdentity, isGameFile, isOwnGame, readGameFacts, tornGameFacts } from './own-game-files.ts'
import { foldersIn } from './project-scaffold.ts'
import { loadRecentProjects, type RecentProjectEntry } from './recent-projects.ts'
import { SharedCopies } from './shared-copies.ts'

/** Where the games are; a spec brings its own. */
export interface GamePlaces {
  documents: string
  recents: readonly RecentProjectEntry[]
  copies: Pick<SharedCopies, 'all'>
}

const places = (): GamePlaces => ({
  documents: documentsDir(),
  recents: loadRecentProjects(),
  copies: new SharedCopies(),
})

type Found = Pick<RecentProjectEntry, 'path' | 'shared' | 'own' | 'ownVersion' | 'builtWith'>

/** The games on disk that are not among `recents`. No game is in it twice, however many ways lead to it. */
function foundOnDisk({ documents, recents, copies }: GamePlaces): Found[] {
  const seen = new Set(recents.map(({ path }) => fileIdentity(path)))
  const root = GLib.build_filenamev([documents, GAMES_FOLDER])
  const own = foldersIn(root).map((dir) => {
    const path = GLib.build_filenamev([root, dir, 'game-project.json'])
    return { path, shared: false, own: isOwnGame(path, documents) }
  })
  const shared = copies.all().map((copy) => ({ ...copy, shared: true, own: false }))
  return [...own, ...shared].filter(({ path }) => {
    const id = fileIdentity(path)
    if (id === null || seen.has(id) || !isGameFile(path)) return false
    seen.add(id)
    return true
  })
}

/** How many games there are to open. Cheap enough for the first screen. */
export function countAllGames(at = places()): number {
  return at.recents.filter(({ missing }) => !missing).length + foundOnDisk(at).length
}

/** All games, the last one changed first; those that cannot be found right now at the end. */
export function loadAllGames(at = places()): RecentProjectEntry[] {
  const found = foundOnDisk(at).map(
    (game): RecentProjectEntry => ({
      name: '',
      caption: '',
      openedAt: 0,
      missing: false,
      ...(readGameFacts(game.path) ?? tornGameFacts(game.path)),
      ...game,
    }),
  )
  const when = ({ changedAt, openedAt }: RecentProjectEntry) => changedAt ?? openedAt
  return [...at.recents, ...found].sort((a, b) => Number(a.missing) - Number(b.missing) || when(b) - when(a))
}
