// The game in a GTK window for `harvest-over-line.mjs`, which bundles this for GJS: the widget the maker plays in, with both
// ends of the maker's own way to a run nearby. `lead` opens the door of the run, `comeIn` goes through it as `RunGuest` does.
import '@gjsify/webrtc/register'
import { GAME_UI, GameProjectResource, hostDevices } from '@pixelrpg/engine'
import { readPage } from '../../packages/home-line/src/index.ts'
import { Engine } from '@pixelrpg/gjs'
import Adw from 'gi://Adw?version=1'
import GLib from 'gi://GLib?version=2.0'
import Gtk from 'gi://Gtk?version=4.0'
import { wayHome } from '../../apps/maker-gjs/src/services/home-door.ts'
import { drivenDoor, drivenGuest, QuietHome } from '../../apps/maker-gjs/src/services/run-ends.probe.ts'
import { answerStdin } from './answer.mjs'
import { handsOn } from './window-hands.mjs'

Adw.init()
const loop = new GLib.MainLoop(null, false)
let widget = new Engine()
let window = null

/** When each frame was drawn, for as long as somebody asks back. */
const KEPT_MS = 60_000
const drawn = []
function watchFrames() {
  globalThis.pixelrpg.excalibur.on('postframe', () => {
    const now = Date.now()
    drawn.push(now)
    while (drawn[0] < now - KEPT_MS) drawn.shift()
  })
}

async function open(project, options = {}) {
  // Each game on a canvas of its own, as the app does it.
  if (widget.excalibur) {
    widget = new Engine()
    window.set_child(widget)
  }
  await widget.initialize()
  await widget.loadProject(project, { playsAtOnce: true, ...options })
  globalThis.pixelrpg = widget.excalibur
  watchFrames()
}

/** What came to the door: how often somebody was asked about, and who sat down where. */
const came = { knocks: 0, seats: [] }

Object.assign(globalThis, {
  ...handsOn(() => widget),
  show(width, height) {
    window = new Gtk.Window({ child: widget, defaultWidth: width, defaultHeight: height, decorated: false })
    window.present()
    return true
  },
  /**
   * Out of sight, as an app that is put away: nothing is drawn any more, and the process goes on. Hidden and not
   * minimised, because on Wayland only a person can bring a minimised window back.
   */
  putAway: () => window.set_visible(false),
  takeOut: () => window.present(),
  /** Over the last so many ms: how many frames a second, and the longest time without one. */
  pace(ms) {
    const now = Date.now()
    const recent = drawn.filter((at) => at > now - ms)
    const gaps = [...recent, now].map((at, i) => at - (recent[i - 1] ?? now - ms))
    return { perSecond: (recent.length * 1000) / ms, longestMs: Math.max(...gaps) }
  },
  came,
  /** Back to building, where the game gets another name, and on again. There once this window leads. */
  build: null,
  playOn: null,
  /** Where the run can be found once somebody waits at the door. */
  door: null,
  /** The game is for so many here. `page`: the folder of the one a browser gets; `null` = there is none. */
  async lead(project, { address, players, page }) {
    const resource = new GameProjectResource(project, { preloadAllMaps: true, preloadAllSpriteSets: true })
    await resource.load()
    resource.data.gameSystems[GAME_UI].config.players = players
    // As in the app, what is built is what is played.
    await open(project, { projectData: resource.data })
    await globalThis.pixelrpg.openGame()
    const home = new QuietHome(address)
    const hosts = async (options) => {
      const room = await hostDevices({
        ...options,
        onKnock: (knock) => {
          if (knock) came.knocks++
          options.onKnock(knock)
        },
        onDevice: (line, guest) => {
          came.seats.push(guest)
          options.onDevice(line, guest)
        },
      })
      globalThis.door = { code: room.code, address, port: home.port, browser: door.browsers.way.address }
      return room
    }
    const door = drivenDoor({
      engine: () => widget.excalibur,
      project: () => resource,
      name: 'Mia',
      address,
      home,
      open: hosts,
      ...(page && { readPage: () => readPage(page) }),
    })
    door.runBegan()
    // As the button of the app does it: first the run, then the door.
    globalThis.build = (name) => {
      globalThis.pixelrpg.setRuntimeMode(false)
      door.runEnded()
      resource.data.name = name
      globalThis.pixelrpg.projectChanged()
      return true
    }
    globalThis.playOn = () => {
      globalThis.pixelrpg.setRuntimeMode(true)
      door.runBegan()
      return true
    }
    return true
  },
  /** What the guest is shown beside the game, with the time. */
  stages: [],
  comeIn({ code, address, port }) {
    const door = wayHome(new QuietHome(address), { address, port })
    const guest = drivenGuest({
      name: 'Ben',
      async open(project) {
        await open(project)
        return {
          playAlong(line) {
            globalThis.onlooker = widget.playAlong(line)
            return globalThis.onlooker
          },
          filesCame: () => void widget.excalibur?.loadMissingSounds(),
        }
      },
      show(stage) {
        const last = globalThis.stages.at(-1)
        if (last?.at === stage.at) return
        globalThis.stages.push({ ...stage, ms: Date.now() })
        console.log(`shown: ${JSON.stringify(stage)}`)
      },
    })
    // The address stays the same, so there is nothing to look for.
    const search = () => ({ door: () => door, stop: () => {} })
    guest.go({ code, door, who: null, search })
    return true
  },
})
// The driver asks for the hero of this device by that name; whoever leads has none.
Object.defineProperty(globalThis, 'me', { get: () => globalThis.onlooker?.plays ?? undefined })
answerStdin(() => loop.quit())
loop.run()
