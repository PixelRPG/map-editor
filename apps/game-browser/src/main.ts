import {
  type Engine,
  EngineEvent,
  indexedDbSaveStore,
  PartingSaveStore,
  resolveTitle,
  type SaveStore,
} from '@pixelrpg/engine'
import { creditFontOnTitle } from './font-credit.ts'
import { fullScreenOnPage, offerFullScreen } from './full-screen-ask.ts'
import { namePage } from './name-page.ts'
import { fetchOtherMaps } from './other-maps.ts'
import { engineOnPage } from './page-engine.ts'
import { pageLeaving, pauseWhenLeft } from './pause-when-left.ts'
import { showHeroInTab } from './tab-picture.ts'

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

  const engine = engineOnPage(canvas, deviceStorage())
  const isLeaving = pageLeaving(window, document)
  engine.setSaveStore((projectId) => pageSaveStore(projectId, isLeaving))
  creditFontOnPage(engine)
  pauseWhenLeft(engine, window, document)

  const fullScreen = fullScreenOnPage(() => engine.playLocale ?? document.documentElement.lang, {
    hold: () => engine.pauseRun(),
    letGo: () => engine.resumeRun(),
  })
  offerFullScreen(engine, fullScreen)
  // The row that begins the game is the tap for it.
  for (const begins of [EngineEvent.NEW_GAME_REQUESTED, EngineEvent.LOAD_REQUESTED] as const) {
    engine.events.on(begins, () => fullScreen.tapped())
  }

  await engine.initialize()

  // The game lies beside the page, whatever address both are served from.
  const projectPath = new URL('game/game-project.json', document.baseURI).href
  await engine.loadProject(projectPath, { playsAtOnce: true })
  namePage(engine, document)
  // Without a title page the game begins at once, so nobody has pressed anything yet.
  if (resolveTitle(engine.gameProjectResource?.data.startup.title).skip) await fullScreen.ask()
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
