/**
 * People with one game, for specs, two or more: a session service and a project
 * each, and real engines that come and go. Only what lies between them is stood in
 * for: the room, the signalling line and the WebRTC channels.
 */

import GLib from '@girs/glib-2.0'
import {
  CHANNEL_AWARENESS,
  CHANNEL_OP,
  type Command,
  EditHistories,
  type Engine,
  FakeRTCPeerConnection,
  GameProjectResource,
  InMemoryTransport,
  JoinError,
  type JoinProblem,
  mapDigest,
  MAX_STEPS,
  MAX_VALUES,
  type MapBounds,
  type MapData,
  PaintCellsCommand,
  PROJECT_SNAPSHOT_VERSION,
  type ProjectOp,
  type ResizeMapCommand,
  type rtcFactoryFor,
  type SignallingTransport,
  wireChannelDelivery,
} from '@pixelrpg/engine'
import { open as playedProject } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import { closedMapsOf } from './closed-maps.ts'
import { changePlacement, type PlacementChange, resizeMap, undoStep } from './own-map-edit.ts'
import type { MapMender } from './collab-map-mend.ts'
import type { CollabSession } from './collab-session.ts'
import { type SessionBackend, type SessionEnd, SessionService } from './session-service.ts'
import { SharedCopies } from './shared-copies.ts'

export const wait = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** A stroke of one cell; `sprite` 0 rubs it out. */
export const stroke = (tileX: number, sprite: number, previous = 0) => {
  const cell = (id: number) => (id ? [{ spriteSetId: 'terrain', spriteId: id }] : [])
  return new PaintCellsCommand({
    layerId: 'ground',
    cells: [{ tileX, tileY: 0, sprites: cell(sprite), previousSprites: cell(previous) }],
  })
}

/** How many edits a session of these games holds: the real limit takes seconds to fill. */
export const WAITING_EDITS = 50

/** Longer than a host at a full table listens before it says no. */
const CONNECT_MS = 4_000
/** Over a slow line, on a busy machine. */
const SNAPSHOT_MS = 5_000

export class Side {
  readonly ends: SessionEnd[] = []
  /** How often somebody could not join us. */
  guestsFailed = 0
  /** Why each of them could not. */
  readonly guestProblems: JoinProblem[] = []
  /** Another app than this one speaks for this side: it says that number, or none. `false`: this app. */
  speaksVersion: number | undefined | false = false
  readonly projectOps: ProjectOp[] = []
  readonly savedMaps: string[] = []
  differs = 0
  readonly differsFrom: Array<string | null> = []
  engine: Engine | null = null
  /** What can be undone in the open project. */
  histories: EditHistories
  resource: GameProjectResource | null = null
  /** Takes the place of the project store, which else is only stood in for. */
  attach: ((session: CollabSession) => void) | null = null
  readonly copies: SharedCopies
  readonly copiesFolder: string
  readonly service: SessionService
  /** The connection of the last session. */
  pc = new FakeRTCPeerConnection()

  constructor(
    readonly name: string,
    backend: SessionBackend,
    private readonly steps: number,
    maxGuests?: number,
  ) {
    this.histories = this.noSteps()
    const folder = GLib.dir_make_tmp('pixelrpg-copies-XXXXXX')
    this.copiesFolder = folder
    this.copies = new SharedCopies(() => folder)

    const side = this
    // A new one for every session, as in the app. A function: it is called with `new`.
    const connect = function () {
      side.pc = new FakeRTCPeerConnection()
      return side.pc
    } as unknown as ReturnType<typeof rtcFactoryFor>
    this.service = new SessionService(
      () => this.resource,
      backend,
      `peer-${name}`,
      SNAPSHOT_MS,
      CONNECT_MS,
      connect,
      () => ({ displayName: name, color: '#3584e4' }),
      WAITING_EDITS,
      this.copies,
      maxGuests,
    )
    this.service.on('session-ended', (end) => this.ends.push(end))
    this.service.on('guest-failed', ({ problem }) => {
      this.guestsFailed++
      this.guestProblems.push(problem)
    })
    this.service.on('games-differ', ({ peerName }) => {
      this.differs++
      this.differsFrom.push(peerName)
    })
    this.service.on('state-changed', () => this.bind())
  }

  private noSteps(): EditHistories {
    return new EditHistories({ steps: this.steps, values: MAX_VALUES })
  }

  /** As the app does it: a game that is opened has nothing to undo yet, also for somebody who comes back. */
  opened(resource: GameProjectResource): void {
    this.resource = resource
    this.histories = this.noSteps()
  }

  get session(): CollabSession | null {
    const state = this.service.getState()
    return state.kind === 'connected' ? state.collab : null
  }

  /** What the window and the project store do whenever the session changes. */
  private bind(): void {
    const { session, resource } = this
    if (!session || !resource) return
    session.setEngine(this.engine)
    if (this.attach) {
      this.attach(session)
      return
    }
    session.onProjectOpReceived = (op) => this.projectOps.push(op)
    session.closedMaps = this.closedMaps(resource)
  }

  /** Guest: what gets a map from the host again. */
  private get mender(): MapMender | undefined {
    return (this.session as unknown as { links: { mender: MapMender }[] } | null)?.links[0]?.mender
  }

  /** Guest: whether a map of the host is still to come. The host may wait before sending it. */
  get isMending(): boolean {
    return this.mender?.isWaiting ?? false
  }

  /** Guest: do what the app does when it finds that a map differs, as often as one likes. */
  mendNow(mapId: string): void {
    const { mender } = this
    if (!mender) return
    ;(mender as unknown as { asked: Map<string, unknown> }).asked.clear()
    mender.mend(mapId)
  }

  private closedMaps(resource: GameProjectResource) {
    return closedMapsOf(resource, (mapId) => this.savedMaps.push(mapId))
  }

  /** Change a thing from outside the map editor, as a page does. */
  change(mapId: string, placementId: string, to: PlacementChange): boolean {
    const { resource } = this
    if (!resource) throw new Error('no project')
    const ports = () => ({ maps: this.closedMaps(resource), engine: this.engine, session: this.session })
    return changePlacement(ports, mapId, placementId, to)
  }

  private stepPorts() {
    const { resource } = this
    if (!resource) throw new Error('no project')
    return {
      maps: this.closedMaps(resource),
      engine: this.engine,
      session: this.session,
      histories: this.histories,
    }
  }

  resize(mapId: string, bounds: MapBounds): ResizeMapCommand | null {
    return resizeMap(this.stepPorts(), mapId, bounds)
  }

  undoStep(mapId: string, command: Command): boolean {
    return undoStep(this.stepPorts(), mapId, command)
  }

  /** Open the map in a fresh engine, as leaving and entering the editor does. */
  async openMap(mapId: string, during?: () => void | Promise<void>): Promise<void> {
    this.closeMap()
    this.session?.setEngine(null, true)
    const game = await playedProject((maps) => {
      for (const id of Object.keys(maps)) maps[id] = this.map(id)
    })
    game.engine.setEditHistories(this.histories)
    const loading = game.engine.loadMap(mapId)
    await during?.()
    await loading
    this.engine = game.engine
    this.session?.setEngine(this.engine)
  }

  closeMap(): void {
    this.session?.setEngine(null)
    this.collect()
    this.engine = null
  }

  /** The other map in the engine that is there already. */
  switchMap(mapId: string): Promise<void> {
    if (!this.engine) throw new Error('no engine')
    return this.engine.loadMap(mapId)
  }

  paint(tileX: number, sprite: number, previous = 0): void {
    this.engine?.executeCommand(stroke(tileX, sprite, previous))
  }

  map(mapId: string): MapData {
    const data = this.resource?.maps.get(mapId)?.mapData
    if (!data) throw new Error(`${this.name} has no map ${mapId}`)
    return data
  }

  /** Painted cells of the top row of a layer, the first one by default: what saving would write. */
  row(mapId: string, layerId?: string): Record<number, number> {
    this.collect()
    const { layers } = this.map(mapId)
    const cells = (layers.find(({ id }) => id === layerId) ?? layers[0]).sprites ?? []
    return Object.fromEntries(cells.map(({ x, spriteId }) => [x, spriteId]))
  }

  /** The name of the one layer. */
  layerName(mapId: string): string {
    return this.map(mapId).layers[0].name
  }

  digest(mapId: string): string {
    this.collect()
    return mapDigest(this.map(mapId))
  }

  collect(): void {
    for (const id of ['room', 'cave']) {
      this.engine?.gameProjectResource?.getMapResource(id)?.syncShadowToMapData()
    }
  }
}

/** What goes out on `line` names another version of the app, in the question for the game and in the copy of it. */
function asAnotherApp(line: { send: (message: never) => void }, version: number | undefined | false): void {
  if (version === false) return
  const { send } = line
  // In the copy the quotes are escaped: it goes in pieces of text.
  const ours = new RegExp(`version(\\\\?":)${PROJECT_SNAPSHOT_VERSION}\\b`)
  const theirs = version === undefined ? 'nothing$1 0' : `version$1 ${version}`
  line.send = (message) => {
    const text = String(message)
    send.call(line, (text.includes('__session/snapshot-') ? text.replace(ours, theirs) : text) as never)
  }
}

export interface Rig {
  host: Side
  /** The first of the {@link guests}, where there are two people. */
  guest: Side
  guests: readonly Side[]
  roomId: string
  /** How often the room was closed. */
  roomClosed(): number
  /** Send a raw message as the guest, past everything its app would stop. */
  smuggle(message: object): void
  /** Somebody else reaches the host's room. Answers whether they were let in. */
  knock(): Promise<boolean>
  /** The line from this side is slow: what it sends waits until the answer is called. */
  hold(from: 'host' | 'guest', of?: Side): () => void
  /** From now on every message is `delay` ms on its way, on every line and in both directions. None overtakes another. Answers whether any still is. */
  slow(delay: () => number): () => boolean
  /** Join and wait until both are in. */
  join(guest?: Side): Promise<void>
  /** Ask to join, up to where the two would connect. */
  startJoin(guest?: Side): Promise<void>
  /** Let the two connect. The host may hear that its second channel is open only `late` ms after the guest. */
  connect(guest?: Side, late?: number): void
  /** Why the last join did not work, or `null`. */
  joinProblem(): JoinProblem | null
  /** The host's app is killed: nothing comes from it any more, and the system closes its sockets. */
  killHost(): void
  /** Nothing comes from this guest any more, no goodbye either, and nobody tells the host. */
  silence(guest: Side): void
  /** What sends the host a sign of life on the line this guest has now, whatever else waits there. */
  signOfLife(guest: Side): () => void
  /** The host's line hangs up before the two are connected. */
  hangUp(code: number): void
  close(): Promise<void>
}

/**
 * @param hangingRoom the room never finishes closing, like a server that still has somebody on the line.
 * @param steps how many steps can be undone.
 * @param friends how many there are to join the host.
 * @param seats how many the host takes in, one for each of them unless told otherwise.
 */
export async function twoGames({
  hangingRoom = false,
  steps = MAX_STEPS,
  friends = 1,
  seats = friends,
} = {}): Promise<Rig> {
  let hostLine = new InMemoryTransport()
  const guestLines = new Map<Side, InMemoryTransport | null>()
  const callbacks: Array<(transport: SignallingTransport) => void> = []
  let closed = 0
  const nobody = async (): Promise<never> => {
    throw new Error('not in this spec')
  }
  const hostBackend: SessionBackend = {
    startBrowsing() {},
    stopBrowsing() {},
    startHosting: async () => ({
      port: 1,
      onPeerConnected: (callback) => callbacks.push(callback),
      setVisible() {},
      renamed() {},
      close: () => {
        closed++
        return hangingRoom ? new Promise<void>(() => {}) : Promise.resolve()
      },
    }),
    connectLan: nobody,
    connectRelay: nobody,
  }
  const guestBackend: SessionBackend = {
    answerMs: 0,
    startBrowsing() {},
    stopBrowsing() {},
    startHosting: nobody,
    connectLan: async () => {
      hostLine = new InMemoryTransport()
      const guestLine = new InMemoryTransport()
      hostLine.other = guestLine
      guestLine.other = hostLine
      for (const callback of callbacks) callback(hostLine)
      return guestLine
    },
    connectRelay: nobody,
  }
  const host = new Side('Mia', hostBackend, steps, seats)
  const guests = ['Tom', 'Eva', 'Ben'].slice(0, friends).map((name) => new Side(name, guestBackend, steps))
  const [first] = guests
  /** The host's end of the line to each guest. */
  const hostEnds = new Map<Side, FakeRTCPeerConnection>()
  const start = await playedProject()
  host.resource = new GameProjectResource('game-project.json', {
    projectData: start.data,
    mapData: (id) => start.maps[id],
    preloadAllMaps: true,
  })
  await host.resource.load()

  for (const guest of guests) {
    guest.service.on('sandbox-project-ready', async ({ sandboxProjectPath }) => {
      const copy = new GameProjectResource(sandboxProjectPath, { preloadAllMaps: true })
      await copy.load()
      guest.opened(copy)
      guest.service.copyOpened(sandboxProjectPath)
    })
  }
  const roomId = await host.service.startHosting({ gameName: () => 'P', hostDisplayName: 'Mia' })
  let joining: Promise<void> | null = null
  let problem: JoinProblem | null = null

  /** One end of the line between the host and `guest`. */
  const channel = (end: 'host' | 'guest', guest: Side, label: string) => {
    const pc = end === 'host' ? (hostEnds.get(guest) ?? host.pc) : guest.pc
    const found = pc.channels.find((candidate) => candidate.label === label)
    if (!found) throw new Error(`${guest.name} has no channel ${label}`)
    return found
  }
  const endsOf = (guest: Side) =>
    (['host', 'guest'] as const).flatMap((end) =>
      [CHANNEL_OP, CHANNEL_AWARENESS].map((label) => channel(end, guest, label)),
    )
  let underWay = 0
  let slowDown = (_line: ReturnType<typeof channel>): void => {}
  const rig: Rig = {
    host,
    guest: first,
    guests,
    roomId,
    roomClosed: () => closed,
    smuggle: (message) => channel('host', first, CHANNEL_OP).deliver(message),
    async knock() {
      let answer: boolean | null = null
      // Whoever is let in is listened to.
      const stranger = { send() {}, onMessage: () => (answer ??= true), close: () => (answer = false) }
      for (const callback of callbacks) callback(stranger as unknown as SignallingTransport)
      await until(() => answer !== null)
      return answer === true
    },
    async startJoin(guest = first) {
      problem = null
      joining = guest.service.joinLan({ name: 'P', host: '', address: '', port: 1, txt: { room: roomId } })
      joining.catch((error: unknown) => {
        problem = error instanceof JoinError ? error.problem : null
      })
      await wait(5)
      hostEnds.set(guest, host.pc)
      guestLines.set(guest, hostLine.other)
    },
    connect(guest = first, late = 0) {
      for (const label of [CHANNEL_OP, CHANNEL_AWARENESS]) {
        const ours = channel('host', guest, label)
        const theirs = guest.pc.simulateIncomingChannel(label)
        wireChannelDelivery(ours, theirs)
        // A closed line closes on both ends, and carries nothing after that.
        const close = ours.close.bind(ours)
        const closeTheirs = theirs.close.bind(theirs)
        ours.close = () => {
          if (ours.readyState === 'closed') return
          close()
          queueMicrotask(() => theirs.close())
        }
        theirs.close = () => {
          if (theirs.readyState === 'closed') return
          closeTheirs()
          queueMicrotask(() => ours.close())
        }
      }
      // Every app here is this one: for a newer one our own number has to look like the older one it is.
      const isNewer = (guest.speaksVersion || 0) > PROJECT_SNAPSHOT_VERSION
      const hosts = isNewer ? PROJECT_SNAPSHOT_VERSION - 1 : host.speaksVersion
      asAnotherApp(channel('host', guest, CHANNEL_OP), hosts)
      asAnotherApp(channel('guest', guest, CHANNEL_OP), guest.speaksVersion)
      endsOf(guest).forEach(slowDown)
      const last = channel('host', guest, CHANNEL_AWARENESS)
      for (const line of endsOf(guest)) if (!late || line !== last) line.open()
      if (late) setTimeout(() => last.open(), late)
    },
    joinProblem: () => problem,
    hold(from, of = first) {
      const line = channel(from, of, CHANNEL_OP)
      const send = line.send
      const waiting: Parameters<typeof send>[0][] = []
      line.send = (message) => void waiting.push(message)
      return () => {
        line.send = send
        for (const message of waiting) line.send(message)
      }
    },
    slow(delay) {
      slowDown = (line) => {
        const { send } = line
        const waiting: Parameters<typeof send>[0][] = []
        line.send = (message) => {
          waiting.push(message)
          underWay++
          // Whichever timer ends first takes the oldest one along.
          setTimeout(() => {
            const next = waiting.shift()
            if (next !== undefined) send.call(line, next)
            // It arrives in a microtask, and GJS can let somebody ask before that.
            queueMicrotask(() => underWay--)
          }, delay())
        }
      }
      for (const guest of hostEnds.keys()) endsOf(guest).forEach(slowDown)
      return () => underWay > 0
    },
    killHost() {
      for (const line of host.pc.channels) line.send = () => {}
      hostLine.cut()
    },
    silence(guest) {
      for (const line of guest.pc.channels) {
        line.close = () => {}
        line.send = () => {}
      }
      const line = guestLines.get(guest)
      if (line) line.other = null
    },
    signOfLife(guest) {
      const line = channel('host', guest, CHANNEL_OP)
      return () => line.deliver({ kind: '__pulse' })
    },
    hangUp: (code) => hostLine.cut(code),
    async join(guest = first) {
      const before = host.pc
      await rig.startJoin(guest)
      // At a full table the host first listens whether everybody is still there.
      await until(() => host.pc !== before || !!problem)
      if (host.pc === before) throw new Error(`the host took ${guest.name} not in: ${problem}`)
      hostEnds.set(guest, host.pc)
      rig.connect(guest)
      await joining
      await until(() => !!guest.session)
      if (!host.session || !guest.session) throw new Error(`no session: ${problem}`)
    },
    async close() {
      void host.service.leaveSession()
      for (const guest of guests) void guest.service.leaveSession()
      await wait(5)
    },
  }
  return rig
}
