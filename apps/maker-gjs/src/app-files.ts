/** Where the files are that come with the app and are not in the program itself. */
export interface AppFiles {
  /** Starter games, the example and `starter-packs.json`. */
  games: string
  /** Holds the engine's `assets/sounds`. */
  engine: string
  /** Holds the GResource with the icons. */
  data: string
  /** The page for whoever plays along from a browser. */
  guestPage: string
}

/**
 * Beside the program in an installed copy (`build:payload` lays them there),
 * at their places in the workspace otherwise. The program's own place decides:
 * the workspace path is baked in at build time and may exist on this machine
 * without being what this program came with.
 */
export function locateAppFiles(
  programPath: string | null | undefined,
  workspace: { app: string; data: string },
  exists: (path: string) => boolean,
): AppFiles {
  const beside = programPath?.replace(/\/[^/]*$/, '')
  if (beside && exists(`${beside}/games/starter-packs.json`)) {
    return { games: `${beside}/games`, engine: `${beside}/engine`, data: beside, guestPage: `${beside}/guest-page` }
  }
  return {
    games: `${workspace.app}/../../games`,
    engine: `${workspace.app}/../../packages/engine`,
    data: workspace.data,
    guestPage: `${workspace.app}/../game-browser/dist/guest-page`,
  }
}
