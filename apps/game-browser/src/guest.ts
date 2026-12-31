import { EngineEvent } from '@pixelrpg/engine'
import { doorOverSocket, joinDevice, readDoorSign } from '@pixelrpg/engine/line'
import { Logger, LogLevel } from 'excalibur'

import { type FullScreenAsk, fullScreenOnPage, offerFullScreen } from './full-screen-ask.ts'
import { GuestPassKeeper, isPlaceKept } from './guest-code.ts'
import { GuestPage } from './guest-page.ts'
import { GuestVisit, type VisitGame } from './guest-visit.ts'
import { guestOptions } from './guest-options.ts'
import { guestSpeech } from './guest-words.ts'
import { fetchOtherMaps } from './other-maps.ts'
import { engineOnPage } from './page-engine.ts'
import { pauseWhenLeft } from './pause-when-left.ts'
import { isSomebodyThere, whenSomebodyIsThere } from './somebody-there.ts'

/*
 * The page an app gives to a browser in the same home, so that somebody without
 * the app plays along. It keeps nothing but what they are called, their options and
 * for a moment the way back to their place: the run, the bag and every save are the leader's.
 */

/** Where the app that served this page has the other end of the line. */
const lineUrl = (): string => `ws://${location.host}/a-line`

/** So often the page notes that they are in the run. */
const SEEN_MS = 10_000

function main(): void {
  const door = doorOverSocket(lineUrl())
  const keeper = new GuestPassKeeper(history, pageShelf())
  const pass = keeper.take(location)
  const speech = guestSpeech(navigator.languages)
  const fullScreen = fullScreenOnPage(() => speech.language)
  const visit: GuestVisit = new GuestVisit(
    {
      join: (code, options) => joinDevice(code, { ...options, session: 'play', door }),
      readSign: (code) => readDoorSign(lineUrl(), code),
      open: (projectFile) => openGame(projectFile, () => void visit.leave(), fullScreen),
      show: (stage) => {
        page.show(stage)
        if (stage.at === 'over' || stage.at === 'nobody') fullScreen.close()
      },
      keep: (ticket, code) => keeper.keep(ticket, code),
      takeOver: () => keeper.takeOver(),
      isElsewhere: () => keeper.isElsewhere,
      isSomebodyThere,
      whenSomebodyIsThere: (onThere) => whenSomebodyIsThere(document, onThere),
      restart: loadAnew,
      restartWaiting: (waiting) => {
        keeper.keepWaiting(waiting)
        loadAnew()
      },
    },
    pass.code,
    pass.ticket,
  )
  const page = new GuestPage(
    document,
    speech,
    pageShelf(),
    () => visit,
    () => fullScreen.tapped(),
  )
  document.getElementById('lost-reload')?.addEventListener('click', () => {
    document.getElementById('lost')?.setAttribute('hidden', '')
    void visit.loadAnew()
  })
  Object.assign(window, { pixelrpgVisit: visit })
  if (pass.waiting) {
    visit.goOn(pass.waiting)
    // They press nothing, so the page has to ask. The way back to their place goes on behind it.
    void fullScreen.ask()
  } else visit.begin(isPlaceKept(pass))
  setInterval(() => visit.isInRun && keeper.seen(), SEEN_MS)
}

async function openGame(projectFile: string, onQuit: () => void, fullScreen: FullScreenAsk): Promise<VisitGame> {
  const engine = engineOnPage(document.getElementById('game') as HTMLCanvasElement, guestOptions(pageShelf()))
  // On a page of its own the pause of a guest is their own menu, and the run goes on.
  pauseWhenLeft(engine, window, document)
  offerFullScreen(engine, fullScreen)
  await engine.initialize()
  engine.setCanQuit(true)
  engine.events.on(EngineEvent.QUIT_REQUESTED, onQuit)
  await engine.loadProject(new URL(projectFile, location.origin).href, { playsAtOnce: true })
  let isOver = false
  if (engine.gameProjectResource) void fetchOtherMaps(engine.gameProjectResource, undefined, () => isOver)
  return {
    playAlong: (line) => engine.together.playAlong(line),
    stop() {
      isOver = true
      sayNothingMore()
      return engine.stop()
    },
  }
}

function loadAnew(): void {
  sayNothingMore()
  location.reload()
}

/** A map that is still on its way breaks off with the page or the server, and that is no fault of the game. */
function sayNothingMore(): void {
  Logger.getInstance().defaultLevel = LogLevel.Fatal
}

/** `undefined` where the browser keeps nothing for this page. */
function pageShelf(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

main()
