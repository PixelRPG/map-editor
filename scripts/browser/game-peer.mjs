// A device of `bring-game.mjs` without a window: the maker's own way to a game in the same network, at both ends.
import '@gjsify/webrtc/register'
import { GameProjectResource, hostDevices, joinDevice } from '@pixelrpg/engine'
import GLib from 'gi://GLib?version=2.0'
import Gst from 'gi://Gst?version=1.0'
import { GameGiver, GameTaker, sourceOf } from '../../apps/maker-gjs/src/services/game-over-line.ts'
import { homeDoor, wayHome } from '../../apps/maker-gjs/src/services/home-door.ts'
import { LanSessionBackend } from '../../apps/maker-gjs/src/services/lan-session-backend.ts'
import { connectLanJoinerTransport, startLanHostServer } from '../../apps/maker-gjs/src/services/lan-signalling.ts'
import { PlayedGames } from '../../apps/maker-gjs/src/services/played-games.ts'
import { roomPass } from '../../apps/maker-gjs/src/services/session-advertisement.ts'
import { answerStdin } from './answer.mjs'

/** The maker's `LanSessionBackend` without Avahi: a test says nothing on the network of whoever runs it. */
const backend = (address) => ({
  port: 0,
  async startHosting({ roomId }) {
    const heard = []
    const server = await startLanHostServer({
      port: 0,
      host: address,
      pass: roomPass(roomId),
      onPeerConnected: (...guest) => {
        for (const hear of heard) hear(...guest)
      },
    })
    this.port = server.address.port
    return { onPeerConnected: (hear) => heard.push(hear), close: () => server.close() }
  },
  connectLan: (host, port, roomId) => connectLanJoinerTransport(host, port, undefined, roomPass(roomId)),
})

const LINE = { session: 'play', iceServers: [] }

/** In MB: now, and the most it ever was. */
const memory = () => {
  const [, said] = GLib.file_get_contents('/proc/self/status')
  const kb = (name) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(new TextDecoder().decode(said))?.[1])
  return { now: kb('VmRSS') / 1024, most: kb('VmHWM') / 1024 }
}

async function open(path) {
  const resource = new GameProjectResource(path, { preloadAllMaps: true, preloadAllSpriteSets: true })
  await resource.load()
  return resource
}

globalThis.device = {
  memory,
  packMs: 0,
  names: [],
  async host(path, address, answer) {
    const resource = await open(path)
    const source = sourceOf(resource)
    const giver = new GameGiver({
      pack: async () => {
        const at = performance.now()
        const packed = await source.pack()
        this.packMs = performance.now() - at
        return packed
      },
      read: source.read,
    })
    const home = backend(address)
    const room = await hostDevices({
      ...LINE,
      door: homeDoor(home, { gameName: () => resource.data.name, hostDisplayName: 'Mia' }),
      onKnock: (knock) => {
        if (!knock) return
        this.names.push(knock.name)
        knock.answer(answer)
      },
      onDevice: (line) => giver.give(line),
    })
    return { code: room.code, port: home.port }
  },
  /** Come in, wait for the whole game and leave. */
  async fetch(code, address, port, cache) {
    const arrival = { at: performance.now(), waited: false }
    const since = () => performance.now() - arrival.at
    const line = await joinDevice(code, {
      ...LINE,
      name: 'Fox',
      door: wayHome(backend(address), { address, port }),
      onWaiting: () => (arrival.waited = true),
    })
    arrival.inMs = since()
    arrival.memoryIn = memory()
    const games = new PlayedGames(() => cache)
    await new Promise((resolve, reject) => {
      let missing = true
      const taker = new GameTaker(line, games, {
        onReady: (project) => {
          arrival.readyMs = since()
          arrival.project = project
          arrival.mark = project.split('/').at(-2)
          missing = games.missing(arrival.mark).length > 0
          if (!missing) resolve()
        },
        onFiles: (files) => {
          arrival.files = files
          resolve()
        },
        onFailed: reject,
      })
      line.events.on('ended', ({ by }) => reject(new Error(`the line ended: ${by}`)))
      setTimeout(() => reject(new Error('it took too long')), 25_000)
      void taker
    })
    arrival.wholeMs = since()
    arrival.memoryWhole = memory()
    await line.leave()
    return arrival
  },
  problem: (...where) =>
    device.fetch(...where).then(
      () => null,
      (error) => error.problem ?? String(error),
    ),
  /** Why this device could not share its game to build, `null` when it could. */
  sharing() {
    try {
      new LanSessionBackend().checkSupport()
      return null
    } catch (error) {
      return { problem: error.problem, cause: String(error.cause?.message) }
    }
  },
  /** The file that brings GStreamer's `nice`, without which no line is opened. */
  nicePlugin: () => Gst.Registry.get().find_plugin('nice').get_filename(),
  /** What the game that lies there would be announced as. */
  async markOf(path) {
    return (await sourceOf(await open(path)).pack()).mark
  },
}

const loop = new GLib.MainLoop(null, false)
answerStdin(() => loop.quit())
loop.run()
