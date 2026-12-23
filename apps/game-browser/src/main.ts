import { Engine, EngineEvent, indexedDbSaveStore, type OptionStorage, StoragePlayerOptions } from '@pixelrpg/engine'
import { pauseWhenLeft } from './pause-when-left.ts'
import { reportReducedMotion } from './reduced-motion.ts'
import { reportSafeArea } from './safe-area.ts'

/**
 * Bootstraps the Excalibur engine against a <canvas id="game"> in index.html
 * and loads the zelda-like project as a demo. Keep this intentionally tiny —
 * it exists to prove the engine runs without a GTK host.
 */
async function main(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null
  if (!canvas) {
    throw new Error('No <canvas id="game"> found in index.html')
  }

  const engine = new Engine(canvas)
  engine.events.on(EngineEvent.ERROR, ({ message, cause }) => {
    console.error('[game-browser] engine error:', message, cause)
  })

  // How the player plays is device config: localStorage here, GSettings in the maker.
  const options = new StoragePlayerOptions(deviceStorage())
  window.addEventListener('storage', () => options.refresh())
  engine.setPlayerOptions(options)
  engine.setSaveStore((projectId) => indexedDbSaveStore(projectId))
  reportSafeArea(engine)
  reportReducedMotion(engine)
  pauseWhenLeft(engine)

  await engine.initialize()

  // The `start` script serves the repo root, so index.html lives at
  // /apps/game-browser/dist/ while the zelda-like assets live at
  // /games/zelda-like/. Absolute path from origin avoids depending on
  // how deep the HTML file is served from.
  const projectPath = new URL('/games/zelda-like/game-project.json', window.location.origin).toString()
  await engine.loadProject(projectPath)
  await engine.openGame()
}

/** `undefined` where the browser keeps nothing for this page, so the options last as long as it does. */
function deviceStorage(): OptionStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

main().catch((err) => {
  console.error('[game-browser] bootstrap failed:', err)
})
