import { Engine, EngineEvent, indexedDbSaveStore, type OptionStorage, StoragePlayerOptions } from '@pixelrpg/engine'
import { AudioContextFactory } from 'excalibur'
import { creditFontOnTitle } from './font-credit.ts'
import { waitForPicture } from './lost-graphics.ts'
import { pageAssetRoot } from './page-assets.ts'
import { pauseWhenLeft } from './pause-when-left.ts'
import { reportReducedMotion } from './reduced-motion.ts'
import { reportSafeArea } from './safe-area.ts'
import { reportTouchscreen } from './touchscreen.ts'
import { unlockAudioOnGesture } from './unlock-audio.ts'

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
  engine.setSoundAssetRoot(pageAssetRoot(document.baseURI))
  creditFontOnPage(engine)
  waitForPictureOnPage(engine, canvas)
  reportSafeArea(engine)
  reportReducedMotion(engine)
  reportTouchscreen(engine, navigator)
  pauseWhenLeft(engine)
  unlockAudioOnGesture(window, () => AudioContextFactory.create())

  await engine.initialize()

  // The `start` script serves the repo root, so index.html lives at
  // /apps/game-browser/dist/ while the zelda-like assets live at
  // /games/zelda-like/. Absolute path from origin avoids depending on
  // how deep the HTML file is served from.
  const projectPath = new URL('/games/zelda-like/game-project.json', window.location.origin).toString()
  await engine.loadProject(projectPath)
  await engine.openGame()
}

function creditFontOnPage(engine: Engine): void {
  const credit = document.getElementById('credit')
  const word = document.getElementById('credit-word')
  if (credit && word) creditFontOnTitle(engine, credit, word)
}

function waitForPictureOnPage(engine: Engine, canvas: HTMLCanvasElement): void {
  const box = document.getElementById('lost')
  const text = document.getElementById('lost-text')
  const button = document.getElementById('lost-reload')
  if (!box || !text || !button) return
  button.addEventListener('click', () => window.location.reload())
  waitForPicture(engine, { canvas, box, text, button }, document)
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
