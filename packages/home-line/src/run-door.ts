import {
  anyDoor,
  BUILDING_KIND,
  CANNOT_KIND,
  checkLineSupport,
  type DeviceLine,
  type DeviceRoom,
  type Engine,
  formatError,
  type GameProjectResource,
  hostDevices,
  JoinError,
  type OpenDoor,
  RETURN_MS,
  SENT_AWAY_KIND,
} from '@pixelrpg/engine'
import type { BrowserDoor } from './browser-door.ts'
import type { GameFiles } from './game-files.ts'
import { GameGiver, type GameSource } from './game-over-line.ts'
import type { BrokenRun, KeptFriend, KeptRun } from './kept-run.ts'
import { LaidOutGame } from './laid-out-game.ts'

/** So many can have a device of their own: a game is for four at the most. */
const MAX_DEVICES = 3

/** Why a door stays shut: nobody said what they are called, this device lacks what a line needs, or anything else. */
export type ShutWhy = 'nameless' | 'unsupported' | 'other'

/** What devices nearby are told of a run. */
export interface RunNearby {
  /** Asked every time it is announced. */
  gameName(): string
  readonly hostDisplayName: string
  /** `false`: only the code finds it. */
  readonly publishLocally: boolean
}

/** What a run needs of the app to let other devices in. */
export interface RunDoorContext {
  engine(): Pick<Engine, 'together' | 'releaseMap' | 'wishSave'> | null
  project(): GameProjectResource | null
  /** The game as it is now, for an app that plays along. */
  sourceOf(project: GameProjectResource): GameSource
  /** The same file by file, as a browser asks for it. */
  gameForBrowsers(project: GameProjectResource): Promise<GameFiles>
  gameName(): string
  /** What the person here is called. */
  displayName(): string
  /** Ask for it, the first time only. `false`: they went back. */
  askName(): Promise<boolean>
  /** Whether devices nearby see the game without its code. */
  isVisibleNearby(): boolean
  /** Nobody touches this device for a while, and its screen has to stay on. */
  keepAwake(isNeeded: boolean): void
  /** Who waits for the next run, whenever that changes. Nobody while one is on. */
  waiting(players: readonly WaitingPlayer[]): void
  /** Somebody came or went, or a run began or ended: {@link RunDoor.hasFriendsIn} may say another thing now. */
  friendsChanged?(): void
  /** The game does not open at the device of somebody who was in the run before. */
  cannotCome(name: string | null): void
  /** What the person here reads when the door stays shut, in their language. */
  shutWords(why: ShutWhy): string
  /** Has what is needed to go on if the app goes away in the middle of a run with others, or while they wait for the next. */
  readonly keeper: RunKeeping
}

export interface RunKeeping {
  /** From now on; `look` says who is in. Called again it only looks anew. */
  keep(look: () => KeptRun | null): void
  /** The run is over. Resolves when nothing is left of it. */
  forget(): Promise<void>
  /** The app has to go, and the run may go on in the next one. Resolves when that is written down. */
  breakOff(): Promise<void>
}

/** Somebody who was in the last run and would like to be in the next one. */
export interface WaitingPlayer {
  /** At the door, the same as long as they are there. */
  readonly seat: number
  readonly name: string | null
  /** `false`: their line broke, and their place is kept for a while. */
  readonly isHere: boolean
}

interface Guest {
  readonly seat: number
  readonly name: string | null
  /** `null` while they are looked for. */
  line: DeviceLine | null
  /** Ends their part in the run that is on. */
  stop: (() => void) | null
  /** Who they were in the last run, so that they are the same in the next one: their hero and their things go by it. */
  was: string | null
}

/**
 * Lets other devices into the run that is played here. The row for it is in the
 * game (`OtherDevicesSystem`); only when somebody picks it is anything opened or
 * said on the network. Between two runs whoever was in stays connected: they
 * hear that the game is being built and nothing of what is built, nobody new
 * comes in, and the next run begins with them and the game as it is then.
 */
export class RunDoor {
  private room: DeviceRoom | null = null
  private giver: GameGiver | null = null
  private laidOut: LaidOutGame<GameFiles> | null = null
  /** `null`: no app finds this device. */
  private isListed: boolean | null = false
  /** By their seat at the door. */
  private readonly guests = new Map<number, Guest>()
  /** Every line that is open, also one that is being told goodbye. */
  private readonly lines = new Set<DeviceLine>()
  /** Counts the runs, so a door that opens too late is closed again. */
  private run = 0
  private isOn = false
  /** Somebody came through this door, so it keeps its code: they come back with it. */
  private hasCome = false
  /** The run that is on goes on from this one, whose door this is again. */
  private goesOnFrom: BrokenRun | null = null
  private isAwake = false

  constructor(
    private readonly ctx: RunDoorContext,
    /** For whoever has no app: they get the page of this one. */
    private readonly browsers: Pick<BrowserDoor, 'open' | 'wayWith' | 'give' | 'takeBack' | 'tells'>,
    /** For apps in the same network. */
    private readonly appDoor: (run: RunNearby) => OpenDoor,
    private readonly open: typeof hostDevices = hostDevices,
    private readonly canReachApps: () => boolean = hasLineToApps,
  ) {}

  /** A run is on. One that is begun anew is the same for whoever is in. */
  runBegan(): void {
    if (this.isOn) {
      // What was saved last is from before.
      if (this.isWithOthers) this.ctx.engine()?.wishSave()
      return
    }
    this.isOn = true
    const together = this.ctx.engine()?.together
    together?.offerDoor(() => void this.openDoor())
    const { room } = this
    if (!room) return
    room.rest(false)
    this.giver?.renew()
    this.laidOut?.renew()
    this.showCode(room)
    // Also those who are away just now.
    together?.expects(new Map(this.inOrder().flatMap(({ seat, was }) => (was === null ? [] : [[seat, was]]))))
    for (const guest of this.inOrder()) this.lead(guest, { isAwaited: true })
    this.changed()
    this.ctx.engine()?.wishSave()
  }

  /**
   * The run that is on goes on from a save of `run`, which broke off: whoever was in comes back
   * without a question while they still look for us, and with the code later. Their hero and things wait as after a broken line.
   */
  async goOn(run: BrokenRun): Promise<void> {
    const { together } = this.ctx.engine() ?? {}
    if (!this.isOn || !together) return
    this.goesOnFrom = run
    const silentMs = Math.max(0, Date.now() - run.aliveAt)
    // Whoever only looked on does so again, or gets a seat that is free then.
    for (const { seat, name, playerId } of run.friends)
      if (playerId !== null)
        together.waitFor({ place: seat, name, playerId, silentMs, onSentAway: () => this.room?.giveUp(seat) })
    this.changed()
    await this.openDoor()
    // Also when it did not open, or they do not look for us any more: then nobody is waited for.
    together.doorKeeps(this.room?.guests ?? [])
  }

  /** Back to building. Whoever was in waits for the next run; where nobody was, the door closes. */
  runEnded(): void {
    if (!this.isOn) return
    this.isOn = false
    this.run++
    const together = this.ctx.engine()?.together
    together?.offerDoor(null)
    if (!this.room || this.guests.size === 0) {
      void this.close()
      return
    }
    this.room.rest(true)
    this.giver?.rest()
    this.laidOut?.rest()
    this.browsers.takeBack()
    for (const guest of this.guests.values()) {
      guest.was = together?.playerAt(guest.seat) ?? guest.was
      this.stopLeading(guest)
      guest.line?.send({ kind: BUILDING_KIND })
    }
    // The seat of whoever is away waits at the door. The run it was in is over.
    together?.doorKeeps([])
    this.changed()
  }

  /** The game is closed, or the window: everybody hears a goodbye. Resolves when it is said. */
  async close(): Promise<void> {
    this.isOn = false
    this.run++
    this.ctx.engine()?.together.offerDoor(null)
    const { room } = this
    this.room = null
    this.hasCome = false
    this.goesOnFrom = null
    this.giver = null
    this.laidOut = null
    room?.close()
    this.guests.clear()
    this.changed()
    // Also a second time: whoever closes the window waits for a goodbye under way.
    await Promise.all([...[...this.lines].map((line) => line.leave()), this.ctx.keeper.forget()])
  }

  /**
   * The system ends the app. Nobody hears a goodbye: as after a crash the others look for this
   * device, and the run can go on. Resolves when the app may go.
   */
  async breakOff(): Promise<void> {
    // It looks once more who is in, so it goes first.
    const isKept = this.ctx.keeper.breakOff()
    this.isOn = false
    this.run++
    this.room = null
    this.guests.clear()
    // Nothing that is taken down after this has a line left to say it on.
    this.lines.clear()
    await isKept
  }

  /**
   * Whether somebody of another device is in the run that is on, their place kept while
   * their line is away. For them the run goes on when the person here takes the tools.
   */
  get hasFriendsIn(): boolean {
    return this.isOn && this.guests.size > 0
  }

  /** Who waits for the next run. */
  get waiting(): readonly WaitingPlayer[] {
    if (this.isOn) return []
    return this.inOrder().map(({ seat, name, line }) => ({ seat, name, isHere: line !== null }))
  }

  /** Somebody who waits is not waited for any more. They may knock again when there is a run. */
  letGo(seat: number): void {
    const guest = this.guests.get(seat)
    if (!guest || this.isOn) return
    guest.line?.send({ kind: SENT_AWAY_KIND })
    this.sendOff(guest)
  }

  private async openDoor(): Promise<void> {
    const { ctx, run } = this
    const together = ctx.engine()?.together
    const project = ctx.project()
    if (!together || !project || this.hasCome) return
    // Once more: there was no way for browsers, and may be one now.
    this.room?.close()
    this.room = null
    together.doorIs({ at: 'opening' })
    const before = this.goesOnFrom
    const kept = before && Date.now() - before.aliveAt < RETURN_MS ? before.friends : []
    try {
      if (!(await ctx.askName())) {
        if (run === this.run) together.doorIs({ at: 'failed', why: ctx.shutWords('nameless') })
        return
      }
      if (run !== this.run) return
      const giver = new GameGiver(this.sourceOf(project))
      const laidOut = new LaidOutGame(() => {
        this.takeBackMaps(project)
        return ctx.gameForBrowsers(project)
      })
      Object.assign(this, { giver, laidOut })
      const reachesApps = this.canReachApps()
      const isListed = ctx.isVisibleNearby()
      const who = { gameName: () => ctx.gameName(), hostDisplayName: ctx.displayName(), publishLocally: isListed }
      this.browsers.tells(() => ({ who: ctx.displayName(), game: ctx.gameName() }))
      const room = await this.open({
        session: 'play',
        name: ctx.displayName(),
        iceServers: [],
        door: anyDoor(...(reachesApps ? [this.appDoor(who)] : []), this.browsers.open),
        guests: MAX_DEVICES,
        ...(before && { code: before.code, kept }),
        onKnock: (knock) => ctx.engine()?.together.knock(knock),
        onDevice: (line, guest) => this.letIn(line, guest, giver),
        onGuests: (guests) => {
          if (this.isOn) ctx.engine()?.together.doorKeeps(guests)
          this.forgetWhoIsGone()
        },
        onFailed: (error) => console.log(`[run-door] somebody did not come in: ${error.problem}`),
      })
      if (run !== this.run) {
        room.close()
        return
      }
      this.room = room
      this.isListed = reachesApps ? isListed : null
      for (const { seat, name, playerId } of kept)
        if (!this.guests.has(seat)) this.guests.set(seat, { seat, name, line: null, stop: null, was: playerId })
      if (kept.length > 0) this.hasCome = true
      this.showCode(room)
    } catch (error) {
      console.warn(`[run-door] the door did not open: ${formatError(error)}`)
      const lacks = (error instanceof JoinError && error.problem === 'unsupported') || !this.canReachApps()
      const why = ctx.shutWords(lacks ? 'unsupported' : 'other')
      if (run === this.run) together.doorIs({ at: 'failed', why })
    }
  }

  private showCode({ code }: DeviceRoom): void {
    const browser = this.browsers.wayWith(code)
    // Now, while the page for whoever comes stands still, or the run begins. Later it would hold up the run.
    if ('address' in browser) void this.laidOut?.get().catch(() => {})
    this.ctx.engine()?.together.doorIs({ at: 'open', code, isListed: this.isListed, browser })
  }

  private letIn(line: DeviceLine, { seat, isBack }: { seat: number; isBack: boolean }, giver: GameGiver): void {
    // Closed while they were on their way in.
    if (this.giver !== giver) {
      void line.leave()
      return
    }
    this.hasCome = true
    const was = isBack ? (this.guests.get(seat)?.was ?? null) : null
    const guest: Guest = { seat, name: line.otherName, line, stop: null, was }
    this.guests.set(seat, guest)
    this.lines.add(line)
    line.events.on('ended', () => {
      this.lines.delete(line)
      if (guest.line === line) Object.assign(guest, { line: null, stop: null })
      this.forgetWhoIsGone()
    })
    line.events.on('message', ({ kind }) => {
      if (kind === CANNOT_KIND) this.cannotCome(guest)
      // Whoever asks for anything has their listeners on, which nobody knows of a line that is new.
      else if (!this.isOn) line.send({ kind: BUILDING_KIND })
    })
    giver.give(line)
    if (this.laidOut) this.browsers.give(line, this.laidOut.get)
    if (this.isOn) this.lead(guest, { isBack })
    this.changed()
    if (!isBack) this.ctx.engine()?.wishSave()
  }

  private lead(guest: Guest, how: { isBack?: boolean; isAwaited?: boolean }): void {
    const { seat, name, line } = guest
    if (!line) return
    const onSentAway = () => this.sendOff(guest)
    const { together } = this.ctx.engine() ?? {}
    guest.stop = together?.lead(line, { name, place: seat, onSentAway, ...how }) ?? null
  }

  private stopLeading(guest: Guest): void {
    guest.stop?.()
    guest.stop = null
  }

  /** The place goes with the line. */
  private sendOff({ seat, line }: Guest): void {
    void line?.leave()
    this.room?.giveUp(seat)
  }

  /** They stay for the run after this one. */
  private cannotCome(guest: Guest): void {
    if (!this.isOn || !guest.stop) return
    this.stopLeading(guest)
    this.ctx.cannotCome(guest.name)
  }

  private inOrder(): Guest[] {
    return [...this.guests.values()].sort((a, b) => a.seat - b.seat)
  }

  /** Whoever has neither a line nor a seat at the door. Without anybody else nothing is left to wait for. */
  private forgetWhoIsGone(): void {
    const { room } = this
    if (!room) return
    for (const { seat, line } of this.inOrder())
      if (!line && !room.guests.some((one) => one.seat === seat)) this.guests.delete(seat)
    if (!this.isOn && this.guests.size === 0) void this.close()
    else this.changed()
  }

  private changed(): void {
    const isNeeded = this.isOn && this.lines.size > 0
    if (isNeeded !== this.isAwake) this.ctx.keepAwake(isNeeded)
    this.isAwake = isNeeded
    this.ctx.waiting(this.waiting)
    this.ctx.friendsChanged?.()
    if (this.isWithOthers) this.ctx.keeper.keep(this.look)
    else void this.ctx.keeper.forget()
  }

  /** Somebody was in, so this run is worth keeping until it ends, and after that for as long as anybody waits for the next. */
  private get isWithOthers(): boolean {
    return this.isOn ? this.hasCome || this.goesOnFrom !== null : this.guests.size > 0
  }

  private readonly look = (): KeptRun | null => {
    const { ctx, room, goesOnFrom } = this
    const project = ctx.project()
    const code = room?.code ?? goesOnFrom?.code
    if (!project || code === undefined) return null
    const friends = room ? this.friendsAt(room) : (goesOnFrom?.friends ?? [])
    const { id: projectId } = project.data
    return { gamePath: project.path, projectId, gameName: ctx.gameName(), code, friends, isBuilding: !this.isOn }
  }

  private friendsAt({ tickets }: DeviceRoom): KeptFriend[] {
    const { together } = this.ctx.engine() ?? {}
    return tickets.map(({ seat, ticket }) => {
      const { name = null, was = null } = this.guests.get(seat) ?? {}
      return { seat, ticket, name, playerId: this.isOn ? (together?.playerAt(seat) ?? null) : was }
    })
  }

  private sourceOf(project: GameProjectResource) {
    const source = this.ctx.sourceOf(project)
    return {
      ...source,
      pack: () => {
        this.takeBackMaps(project)
        return source.pack()
      },
    }
  }

  /** What is painted is in the maps only once the engine has given it back. */
  private takeBackMaps(project: GameProjectResource): void {
    const engine = this.ctx.engine()
    for (const { id } of project.data.maps) engine?.releaseMap(id)
  }
}

/** Two apps find each other over WebRTC, and not every system has the parts for it. */
function hasLineToApps(): boolean {
  try {
    checkLineSupport()
    return true
  } catch (error) {
    if (error instanceof JoinError) return false
    throw error
  }
}
