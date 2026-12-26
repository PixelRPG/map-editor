import {
  Engine,
  EngineEvent,
  indexedDbSaveStore,
  PartingSaveStore,
  type SaveStore,
  StoragePlayerOptions,
} from '@pixelrpg/engine'
import { AudioContextFactory } from 'excalibur'
import { creditFontOnTitle } from './font-credit.ts'
import { waitForPicture } from './lost-graphics.ts'
import { namePage } from './name-page.ts'
import { fetchOtherMaps } from './other-maps.ts'
import { pageAssetRoot } from './page-assets.ts'
import { pageLeaving, pauseWhenLeft } from './pause-when-left.ts'
import { quietWhenHidden } from './quiet-when-hidden.ts'
import { reportReducedMotion } from './reduced-motion.ts'
import { reportSafeArea } from './safe-area.ts'
import { showHeroInTab } from './tab-picture.ts'
import { reportTouchscreen } from './touchscreen.ts'
import { unlockAudioOnGesture } from './unlock-audio.ts'

/**
 * Bootstraps the Excalibur engine against a <canvas id="game"> in index.html
 * and opens the project in `game/`. Keep this intentionally tiny —
 * it exists to prove the engine runs without a GTK host.
 */
async function main(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null
  if (!canvas) {
    throw new Error('No <canvas id="game"> found in index.html')
  }

  const engine = new Engine(canvas)
  // For the console and for `scripts/play-in-browser.mjs`: `pixelrpg.getRuntimeSnapshot()`.
  Object.assign(window, { pixelrpg: engine })
  engine.events.on(EngineEvent.ERROR, ({ message, cause }) => {
    console.error('[game-browser] engine error:', message, cause)
  })

  // How the player plays is device config: localStorage here, GSettings in the maker.
  const options = new StoragePlayerOptions(deviceStorage(), navigator.languages)
  window.addEventListener('storage', () => options.refresh())
  engine.setPlayerOptions(options)
  const isLeaving = pageLeaving(window, document)
  engine.setSaveStore((projectId) => pageSaveStore(projectId, isLeaving))
  engine.setSoundAssetRoot(pageAssetRoot(document.baseURI))
  creditFontOnPage(engine)
  waitForPictureOnPage(engine, canvas)
  reportSafeArea(engine)
  reportReducedMotion(engine)
  reportTouchscreen(engine, navigator)
  pauseWhenLeft(engine, window, document)
  quietWhenHidden(document, () => AudioContextFactory.create())
  unlockAudioOnGesture(window, () => AudioContextFactory.create())

  await engine.initialize()

  // The game lies beside the page, whatever address both are served from.
  const projectPath = new URL('game/game-project.json', document.baseURI).href
  await engine.loadProject(projectPath, { playsAtOnce: true })
  namePage(engine, document)
  if (!(await engine.openGame())) throw new Error('The project has no map to begin on')
  await uncover()
  showHeroInTab(engine, document)
  if (engine.gameProjectResource) void fetchOtherMaps(engine.gameProjectResource)
}

/** Take the loading picture of index.html away, once the game has drawn what is behind it. */
async function uncover(): Promise<void> {
  for (let frame = 0; frame < 2; frame++) await new Promise((drawn) => requestAnimationFrame(drawn))
  document.getElementById('wait')?.classList.add('gone')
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
  waitForPicture(engine, { canvas, box, text, button }, document)
}

function pageSaveStore(projectId: string, isLeaving: () => boolean): SaveStore | null {
  const [store, shelf] = [indexedDbSaveStore(projectId), deviceStorage()]
  return store && shelf ? new PartingSaveStore(store, projectId, shelf, isLeaving) : store
}

/** `undefined` where the browser keeps nothing for this page, so the options last as long as it does. */
function deviceStorage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

main().catch((err) => {
  console.error('[game-browser] bootstrap failed:', err)
  // index.html says it, since it can do so without this file too.
  window.dispatchEvent(new Event('gamefailed'))
})
