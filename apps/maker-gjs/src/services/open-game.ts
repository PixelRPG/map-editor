import type { GameProjectResource } from '@pixelrpg/engine'
import { type GameFiles, gameFiles, gameNow, type GameSource, packGame } from '@pixelrpg/home-line'

import { filesOf, readerOf } from './project-files.ts'

/** The open game of this app, from its folder, for an app that plays along. */
export function sourceOf(resource: GameProjectResource): GameSource {
  const read = readerOf(resource)
  return {
    pack: () => packGame(resource, filesOf(resource), read),
    read: ({ path, kind }) => read(path, kind),
  }
}

/** The open game as it is now, file by file, as a browser asks for it. */
export async function gameForBrowsers(resource: GameProjectResource): Promise<GameFiles> {
  const read = readerOf(resource)
  const { game, files } = await gameNow(resource, filesOf(resource), read)
  return gameFiles(
    game,
    files.map(({ path, kind }) => ({ path, read: () => read(path, kind) })),
  )
}
