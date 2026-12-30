// The door of the maker for the window of `play-from-browser.mjs`: what is offered, asked and given is the app's own.
import { BrowserDoor, readPage } from '../../packages/home-line/src/index.ts'
import { StoragePlayerOptions } from '@pixelrpg/engine'
import { RunDoor } from '../../apps/maker-gjs/src/services/run-door.ts'

/** How long the leader sees one and the same picture, in ms, since the last question. */
let gaps = []

/** `address`: where the door listens; nobody in the network is told of it. */
globalThis.leadHome = ({ address, page, language, name }) => {
  const engine = globalThis.pixelrpg
  engine.setPlayerOptions(new StoragePlayerOptions(undefined, [language]))
  const door = new RunDoor(
    {
      engine: () => engine,
      project: () => engine.gameProjectResource,
      gameName: () => 'Harvest',
      displayName: () => name,
      askName: async () => true,
      isVisibleNearby: () => false,
      keepAwake: () => {},
      waiting: () => {},
      cannotCome: () => {},
    },
    new BrowserDoor({ readPage: () => readPage(page), findAddress: () => address }),
    // Apps have a play of their own (`play-along.mjs`).
    { startHosting: () => Promise.reject(new Error('no app comes in here')) },
  )
  door.runBegan()
  globalThis.runDoor = door
  let last = performance.now()
  engine.excalibur.on('postframe', () => {
    const now = performance.now()
    gaps.push(now - last)
    last = now
  })
  return true
}

/** What the system of a phone does when its screen goes dark: every line is cut without a goodbye. No new one comes about for so long. */
globalThis.cutLines = (ms) => {
  const { server, door } = globalThis.runDoor.browsers
  const { came } = door
  door.came = (wire) => wire.close()
  setTimeout(() => {
    door.came = came
  }, ms)
  for (const socket of server.sockets) socket.close(1001, null)
  return true
}

/** The longest gaps between two pictures since this was asked the last time. */
globalThis.longestGaps = () => {
  const all = gaps.sort((a, b) => b - a)
  gaps = []
  return { frames: all.length, longest: all.slice(0, 5).map(Math.round) }
}
