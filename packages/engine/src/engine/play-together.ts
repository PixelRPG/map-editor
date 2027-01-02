import type { Engine as ExcaliburEngine } from 'excalibur'
import type { Command, CommandDirection } from '../commands/types.ts'
import { EditsOfRun } from '../play-line/edits-of-run.ts'
import { InOrder } from '../play-line/in-order.ts'
import { ledEditIn } from '../play-line/led-edit.ts'
import type { LedMap } from '../play-line/led-run.ts'
import type { PlayLine } from '../play-line/long-messages.ts'
import { MAP_AIR } from '../play-line/map-air.ts'
import { MAP_SHEETS, sheetsOf } from '../play-line/map-sheets.ts'
import { airOf } from '../types/data/MapAir.ts'
import type { EditWord } from '../play-line/messages.ts'
import { Onlooker } from '../play-line/onlooker.ts'
import { OpenMoments, runIn } from '../play-line/open-moments.ts'
import { type AwaitedPlayer, type GuestOptions, type GuestSeats, RunLeader } from '../play-line/run-leader.ts'
import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { steerOverLine } from '../services/line-hands.ts'
import { endLinesWith, keepPlayers, leaveLineSeat, setLineSeatAway, takeLineSeat } from '../services/line-seats.ts'
import { type DoorNow, noteDoor, noteKnock, offerOtherDevices } from '../services/other-devices.ts'
import { placesLeft } from '../services/play-along.ts'
import { livingMaps } from '../services/scene-life.ts'
import type { DecodedOperation } from '../sync/apply-operation.ts'
import type { Knock } from '../sync/door-questions.ts'
import type { GuestSeat } from '../sync/guest-seats.ts'
import type { MapData, SpriteSetData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import type { EngineBus } from '../utils/engine-bus.ts'
import { GameOfRun } from './game-of-run.ts'
import type { ProjectLoader } from './project-loader.ts'
import type { RecordEdit } from './project-of-run.ts'
import { SoundFiles } from './sound-files.ts'

type Late = EngineEventMap[EngineEvent.WAITS_FOR_NEXT_RUN]['what']

export interface PlayTogetherHost {
  readonly excalibur: ExcaliburEngine
  readonly events: EngineBus
  readonly loader: ProjectLoader
  activeScene(): MapScene | null
  project(): GameProjectResource | null
  localPlayerId(): string
  /** In ms; only a test has another one than the page. */
  readonly now?: () => number
  /** Whatever shows a picture of that sheet is drawn anew. */
  drawAgain(spriteSetId: string): void
  /** Do an edit of the device that leads to the copy of that map here: on the screen, loaded, or still in its file. */
  applyLedEdit(mapId: string, edit: DecodedOperation): void | Promise<void>
  /** The same for its music and mood. */
  takeLedAir(mapId: string, air: unknown): Promise<void>
  /** The same for the sheets it draws from. */
  takeLedSheets(mapId: string, sheets: unknown): Promise<void>
  /** Somebody at another device is about to get a seat. */
  friendComes(): void
}

/** A page nobody sees gets no frames; the others still have to hear that somebody is there. */
const SIGN_OF_LIFE_MS = 500

/** Leads the run of this engine for others, or shows the one another device leads. */
export class PlayTogether {
  private leader: RunLeader | null = null
  private onlooker: Onlooker | null = null
  /** What is done to the maps here because a leader said so. */
  private readonly order = new InOrder()
  private timer: ReturnType<typeof setInterval> | null = null
  private last: MapScene | null = null
  private readonly steering = new Map<string, () => void>()
  /** The run whose builder was told that one of these waits for the next. */
  private readonly toldOfRun = new Map<Late, object | null>()

  private readonly moments: OpenMoments
  private readonly edits: EditsOfRun
  private readonly game: GameOfRun
  private readonly files: SoundFiles

  constructor(private readonly host: PlayTogetherHost) {
    this.moments = new OpenMoments(host.events, () => this.scenes())
    this.edits = new EditsOfRun(host.events, {
      shownMapId: () => this.sceneOnScreen()?.mapResource.mapData.id,
      tell: (word) => this.leader?.tellEdit(word),
    })
    this.game = new GameOfRun({
      loader: host.loader,
      project: () => host.project(),
      isRunOn: () => this.scenes().some((scene) => runIn(scene) !== null),
      drawAgain: (id) => host.drawAgain(id),
      tooLarge: () => this.sayLate('picture'),
    })
    this.files = new SoundFiles({
      sounds: () => host.loader.sounds,
      tooLarge: () => this.sayLate('sound'),
    })
    endLinesWith(host.excalibur, (playerId) => this.leader?.sendAway(playerId))
    host.excalibur.on('postupdate', this.afterFrame)
    host.excalibur.on('preupdate', this.beforeFrame)
  }

  /** Whoever is at the other end of `line` sees what is played here from now on, or plays along if they ask for it and the game has room. Returns what ends it. */
  lead(line: PlayLine, options?: GuestOptions): () => void {
    const stops = [this.leading().admit(line, options), this.files.give(line)]
    return () => {
      for (const stop of stops) stop()
    }
  }

  /**
   * Who was in the run before and may follow into this one, by their place at the door:
   * each of them is the same player again, whoever is back first.
   */
  expects(players: ReadonlyMap<number, string>): void {
    if (players.size > 0) this.leading().expects(players)
  }

  /** Keep a seat in the run that goes on from a save for somebody who was in it, for as long as {@link doorKeeps} says so, on the map they were on. `false`: there is no room. */
  waitFor(player: AwaitedPlayer): boolean {
    const isKept = this.leading().waitFor(player)
    const playerId = isKept ? this.playerAt(player.place) : null
    if (playerId !== null) this.host.loader.waitWhereTheyWere(playerId)
    return isKept
  }

  /** Who somebody with that place at the door is in this run, or will be; `null` = they play nobody. */
  playerAt(place: number): string | null {
    return this.leader?.playerAt(place) ?? null
  }

  /** Somebody changed a map that is not on the screen here; the others are heard of by the events. */
  builtOn(mapId: string, command: Command, direction: CommandDirection): void {
    this.edits.hear(command, direction, mapId)
  }

  /** Somebody gave a map other music or another mood. */
  airChanged(map: MapData): void {
    this.leader?.tellEdit({ mapId: map.id, kind: MAP_AIR, payload: airOf(map), direction: 'apply' })
  }

  /** Somebody gave a map another sheet to draw from, or took one away. */
  mapSheetsChanged(map: MapData): void {
    this.leader?.tellEdit({ mapId: map.id, kind: MAP_SHEETS, payload: sheetsOf(map), direction: 'apply' })
  }

  /** This was changed of the project, and the run here has it already. */
  projectChanged(edits: readonly RecordEdit[]): void {
    this.leader?.tellGame(this.game.projectChanged(edits))
  }

  /**
   * Whether everybody can come to that map. One that was made in this run no friend has, and whoever went there
   * would be out of the game, so its door stays shut until the next run brings it.
   */
  mayGoTo(mapId: string): boolean {
    if (!this.leader || this.leader.isIdle) return true
    const isOfRun = this.host.loader.isMapOfRun(mapId)
    if (!isOfRun) this.sayLate('map')
    return isOfRun
  }

  /** Somebody changed a sheet, see {@link GameOfRun.sheetChanged}. */
  sheetChanged(id: string, latest: () => SpriteSetData | undefined): void {
    this.game.sheetChanged(id, latest)
    this.tellSheet()
  }

  /** One after the other, so what else is said never waits for more than one picture. */
  private tellSheet(): void {
    if (!this.leader || this.leader.guestCount === 0 || this.leader.isBusy) return
    const word = this.game.nextSheet(this.now())
    if (word) this.leader.tellGame(word)
  }

  private now(): number {
    return this.host.now?.() ?? performance.now()
  }

  /** Once in a run for each, or a child who draws would hear it after each stroke. */
  private sayLate(what: Late): void {
    const run = this.host.loader.runProject
    if (run === this.toldOfRun.get(what)) return
    this.toldOfRun.set(what, run)
    this.host.events.emit(EngineEvent.WAITS_FOR_NEXT_RUN, { what })
  }

  private leading(): RunLeader {
    this.leader ??= new RunLeader(
      {
        events: this.host.events,
        maps: () => this.maps(),
        isChanging: () => this.host.loader.isChanging,
        open: (scene) => this.moments.on(scene),
        gameId: () => this.game.id,
        marks: (mapId, homes) => this.game.marks(mapId, homes),
        bring: (lacks) => this.game.bring(lacks),
        seats: this.seats,
      },
      this.host.now,
    )
    this.timer ??= setInterval(this.afterFrame, SIGN_OF_LIFE_MS)
    return this.leader
  }

  /** The same with a hero of one's own, or only looking on when there is no room (`Onlooker.plays`). */
  playAlong(line: PlayLine): Onlooker {
    return this.lookOn(line, true)
  }

  /** Show what is played at the other end of `line`, in the place of whatever is on the screen. */
  lookOn(line: PlayLine, wantsToPlay = false): Onlooker {
    this.onlooker?.dispose()
    const { events, excalibur, loader } = this.host
    this.onlooker = new Onlooker(
      {
        events,
        order: this.order,
        gameId: () => this.game.id,
        prepare: (needs) => this.game.prepare(needs),
        take: (word) => this.game.take(word),
        show: (start) => loader.lookOn(start),
        steer: (playerId, through) => steerOverLine(excalibur, playerId, through),
        edit: (word) => this.takeEdit(word),
      },
      line,
      this.host.now,
      wantsToPlay,
    )
    this.files.takeFrom(line)
    return this.onlooker
  }

  /** Whoever leads says what may change in a run, and nothing else; a newer app that says more is told so by its version. */
  private takeEdit({ mapId, ...op }: EditWord): void | Promise<void> {
    if (op.kind === MAP_AIR) return this.host.takeLedAir(mapId, op.payload)
    if (op.kind === MAP_SHEETS) return this.host.takeLedSheets(mapId, op.payload)
    const edit = ledEditIn(op)
    if (!edit) throw new Error(`No edit for a run: ${op.kind}`)
    return this.host.applyLedEdit(mapId, edit)
  }

  /**
   * The host can let other devices in: a game for several offers it on the page
   * where somebody joins, and `open` is called when it is wanted. `null` = no more.
   */
  offerDoor(open: (() => void) | null): void {
    offerOtherDevices(this.host.excalibur, open)
  }

  /** How the door stands, for whoever waits at the page. */
  doorIs(now: DoorNow | null): void {
    noteDoor(this.host.excalibur, now)
  }

  /** Ask the people here about somebody at the door, as `HostDevicesOptions.onKnock` hears of them. */
  knock(knock: Knock | null): void {
    noteKnock(this.host.excalibur, knock)
  }

  /** Who sits at the door, as `HostDevicesOptions.onGuests` hears of it: the seat of whoever got lost waits as long as it does there. */
  doorKeeps(places: readonly GuestSeat[]): void {
    this.leader?.doorKeeps(places)
  }

  /** How many look on at what is played here. */
  get guestCount(): number {
    return this.leader?.guestCount ?? 0
  }

  dispose(): void {
    this.stopLeading()
    this.moments.stop()
    this.edits.stop()
    this.onlooker?.dispose()
    this.onlooker = null
    this.files.stopTaking()
    this.host.excalibur.off('postupdate', this.afterFrame)
    this.host.excalibur.off('preupdate', this.beforeFrame)
  }

  private readonly afterFrame = () => {
    // Whoever hangs up says nothing here.
    if (this.leader?.isIdle) this.stopLeading()
    this.tellSheet()
    this.leader?.tick()
    this.files.tick(this.now())
    this.onlooker?.tell()
  }
  private readonly beforeFrame = () => this.onlooker?.tick()

  private readonly seats: GuestSeats = {
    left: () => placesLeft(this.host.excalibur),
    keep: (playerIds) => keepPlayers(this.host.excalibur, playerIds),
    take: (through, name, before) => {
      const { excalibur } = this.host
      this.host.friendComes()
      const playerId = takeLineSeat(excalibur, this.host.localPlayerId(), name, before)
      if (playerId !== null) this.steering.set(playerId, steerOverLine(excalibur, playerId, through))
      return playerId
    },
    leave: (playerId) => {
      this.steering.get(playerId)?.()
      this.steering.delete(playerId)
      leaveLineSeat(this.host.excalibur, playerId, this.host.localPlayerId())
    },
    setAway: (playerId, ms) => setLineSeatAway(this.host.excalibur, playerId, ms, this.host.localPlayerId()),
  }

  private stopLeading(): void {
    this.leader?.dispose()
    this.leader = null
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Every map that is played, the one on the screen first. */
  private scenes(): readonly MapScene[] {
    const shown = this.sceneOnScreen()
    const others = livingMaps(this.host.excalibur).filter((scene) => scene !== shown && scene instanceof MapScene)
    return [...(shown ? [shown] : []), ...(others as MapScene[])]
  }

  private maps(): readonly LedMap[] {
    return this.scenes().map((scene) => ({ scene, map: scene.mapResource.mapData }))
  }

  /** On the way to the same map again there is a moment without any; that is no end of the run. */
  private sceneOnScreen(): MapScene | null {
    const scene = this.host.activeScene()
    if (scene || !this.host.loader.isChanging) this.last = scene
    return this.last
  }
}
