import type { GameProjectResource } from '@pixelrpg/engine'
import { type GameFiles, gameFiles } from '@pixelrpg/home-line'

import { gameNow } from './game-pack.ts'
import { filesOf, readerOf } from './project-files.ts'

/** The open game as it is now, file by file, as a browser asks for it. */
export async function gameForBrowsers(resource: GameProjectResource): Promise<GameFiles> {
  const read = readerOf(resource)
  const { game, files } = await gameNow(resource, filesOf(resource), read)
  return gameFiles(
    game,
    files.map(({ path, kind }) => ({ path, read: () => read(path, kind) })),
  )
}
