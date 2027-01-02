import type { Actor, Scene } from 'excalibur'
import { InputSourceComponent, MoveRouteComponent } from '../components/index.ts'
import { bagRefusal } from '../services/bag-refusal.ts'
import { friendHomes } from '../services/friend-home.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import type { HandsStep, LineHands } from '../services/line-hands.ts'
import { waitedForOn } from '../services/map-waits.ts'
import type { GuestSeat } from '../sync/guest-seats.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { whoseTurn } from '../services/whose-turn.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import type { LineMessage } from '../sync/device-line.ts'
import { type EngineBus, isSaidOn, type MapEvents, mapEventsOf } from '../utils/engine-bus.ts'
import { type GameMarks, type Lacks, markedParts } from './game-marks.ts'
import { HANDS_KIND, handsIn } from './hands.ts'
import { HandsIn } from './hands-in.ts'
import { type LedMap, LedRun } from './led-run.ts'
import { LongMessages, type PlayLine } from './long-messages.ts'
import {
  BAG_KIND,
  type BagWord,
  bagWordIn,
  EDIT_KIND,
  type EditWord,
  GAME_KIND,
  type GameWord,
  LOOK_ON_KIND,
  lookOnIn,
  PLACES_KIND,
  PLAY_VERSION,
  READY_KIND,
  readyIn,
  REPLY_KIND,
  replyIn,
  type ReplyWord,
  REFUSED_KIND,
  SCENE_KIND,
  SENT_AWAY_KIND,
  type SceneWord,
  SKIP_KIND,
  type SkipWord,
  skipWordIn,
  STEP_KIND,
  WHOLE_KIND,
} from './messages.ts'
import { runIn } from './open-moments.ts'
import { Silence } from './silence.ts'
import { TextsMeanwhile } from './unread-texts.ts'
import { crosses, type Said } from './what-crosses.ts'

/** What {@link RunLeader} needs of the game it leads. */
export interface LeadHost {
  readonly events: EngineBus
  /** Every map that is played, the one on the screen first; none while nothing is. */
  maps(): readonly LedMap[]
  /** Whether a map is on its way onto the screen or into the run. */
  isChanging?(): boolean
  /** What is open on one of them (`OpenMoments`). */
  open(scene: Scene): readonly Said[]
  /** The id of the project the run plays. */
  gameId(): string
  /** What it takes for a scene on that map, with the friends who live on `homes`. */
  marks(mapId: string, homes: readonly string[]): GameMarks
  /** Whatever somebody lacks of that, as it is now. Absent = nobody ever does. */
  bring?(lacks: Lacks): readonly LineMessage[]
  /** Who can play along; absent = everybody only looks on. */
  readonly seats?: GuestSeats
}

/** Where those sit who play along. */
export interface GuestSeats {
  /** How many more find room. */
  left(): number
  /** A hero for one more, steered through these: whose it is, `null` = there is no room. `before`: who they were in the last run. */
  take(through: LineHands, name: string | null, before?: string): string | null
  /** These players are on their way, and nobody else is to be one of them. */
  keep(playerIds: readonly string[]): void
  /** They will not come back. */
  leave(playerId: string): void
  /** For so long nothing has come from them; `null` = they are there. */
  setAway(playerId: string, ms: number | null): void
}

const NOTHING_NEEDED: GameMarks = { game: 'none', maps: {}, sheets: {} }

/** So long nothing from somebody who plays along, and their hero waits off the map. They stand long before (`HANDS_SILENCE_MS`). */
export const AWAY_MS = 3000

/** What is known of somebody beside their line. */
export interface GuestOptions {
  readonly name?: string | null
  /**
   * Their seat at the door (`GuestSeat.seat`). With it their seat in the run waits as long
   * as the door keeps that one ({@link RunLeader.doorKeeps}); without it a line that is over is a goodbye.
   */
  readonly place?: number
  /** They had that place before, on another line. */
  readonly isBack?: boolean
  /** They were in the run before this one and are on their way into it: when there are fewer seats now, theirs goes before that of a higher `place`. */
  readonly isAwaited?: boolean
  /** They were told to go, or nobody waits for them any more: their line and their place can go now. */
  readonly onSentAway?: () => void
}

/** Somebody who was in the run a save is of, and may come back to it. */
export interface AwaitedPlayer extends Pick<GuestOptions, 'name' | 'onSentAway'> {
  readonly place: number
  /** Whose hero and things are theirs in the save. */
  readonly playerId: string
  /** For how long nothing has come from them already. */
  readonly silentMs?: number
}

/** The seat of a guest in the run, which outlasts their line where it may. */
interface Held {
  readonly playerId: string
  readonly name: string | null
  readonly place: number | undefined
  readonly onSentAway?: () => void
  /** Who has it now; `null` = it waits for them. */
  guest: Guest | null
  /** When anything came from them the last time. */
  heardAt: number
}

interface Guest extends GuestOptions {
  readonly line: PlayLine
  readonly out: LongMessages
  /** They have asked, and get their answer with the next {@link RunLeader.tick}; however often they ask, one. */
  isAsking: boolean
  /** They would like to play and not only look on. */
  wantsToPlay: boolean
  /** They have not asked for anything yet, and those behind them do not get the last seat. */
  isAwaited: boolean
  /** Their seat, with the hero. */
  held: Held | null
  /** What they press in the scene that is on. */
  hands: HandsIn | null
  /** Up to which moment of their run their hero has walked, as the places have it. */
  walkedMs: number | null
  /** When anything came from them the last time. */
  heardAt: number
  readonly silence: Silence
  /** The map they see, `null` while no run is on. */
  run: LedRun | null
  /** They were told which game it is, so they hear of its scenes. */
  isTold: boolean
  /** The scene they have built and wait for the state of. */
  readyFor: number | null
  /** What their scene takes, as it was said to them the last time. Made anew for each answer it would cost a frame. */
  needs: GameMarks
  /** The maps of friends they were told of for it. */
  homes: readonly string[]
  /** The scene was said, and they have not answered yet: one word at a time, or they would lack the same thing twice. */
  isAsked: boolean
  /** What they were brought for it the last time, each part with its mark. */
  brought: readonly string[]
  /** What they still have to get for that: all of it goes at once, when nothing long is on its way. */
  lacks: Lacks | null
  /** They came to the map they see through a door. */
  byDoor?: boolean
  /** What is said in the scene while they have not built it. */
  texts: TextsMeanwhile
  /** They have the whole state of the scene that is on, so they get its steps. */
  isIn: boolean
}

/**
 * Tells everybody who looks on what happens in the run on this device, and
 * walks the heroes of those who play along by what they press, and takes their
 * replies in a talk that is theirs, what they want of their own bag and a skip of a scene that is theirs. Nothing else a guest says can
 * change the run, nobody is waited for, and whoever leaves is not missed.
 *
 * Whoever has a hero sees the map that one is on, whoever only looks on the one on the
 * screen, and of the other maps nobody hears.
 *
 * Call {@link tick} after every update of the scene, and now and then where a hidden page has none.
 */
export class RunLeader {
  private readonly guests = new Set<Guest>()
  /** Every seat of the run that is a guest's, in the order they were taken. */
  private held: Held[] = []
  /** Who they were in the run before, by their place at the door, until they sit down in this one. */
  private expected: ReadonlyMap<number, string> = new Map()
  private readonly stopHearing: () => void
  /** One for each map that is played, the one on the screen first. */
  private runs: readonly LedRun[] = []
  /** For everybody who comes to a map in the same moment, and no longer: not everything that changes is told. */
  private words = new WeakMap<LedRun, SceneWord>()
  /** The maps somebody is on the way to through a door. */
  private readonly doorsTo = new Set<string>()
  /** Not from 1: somebody who comes back to a game that was begun anew must not take its scene for theirs. */
  private sceneNumber = Math.floor(Math.random() * 1e6) * 100

  constructor(
    private readonly host: LeadHost,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.stopHearing = host.events.hearAll((type, event, from) => this.hear([type, event] as unknown as Said, from))
  }

  /** How many are there, whether they see something yet or not. */
  get guestCount(): number {
    return this.guests.size
  }

  /** Whether something long is still on its way to somebody. */
  get isBusy(): boolean {
    return [...this.guests].some(({ out }) => out.isBusy)
  }

  /** Whether nobody is there and nobody is waited for. */
  get isIdle(): boolean {
    return this.guests.size === 0 && this.held.length === 0 && this.expected.size === 0
  }

  /** Those of the run before come back as who they were, by their place at the door. */
  expects(players: ReadonlyMap<number, string>): void {
    this.expected = players
    this.host.seats?.keep([...players.values()])
  }

  /** Who is or will be the one with that place at the door; `null` = nobody. */
  playerAt(place: number): string | null {
    return this.held.find((held) => held.place === place)?.playerId ?? this.expected.get(place) ?? null
  }

  /** Keep a seat for somebody as if their line had just broken. `false`: there is no room. */
  waitFor({ place, playerId, name = null, silentMs = 0, onSentAway }: AwaitedPlayer): boolean {
    let held: Held | null = null
    const taken =
      this.host.seats?.take(
        this.handsFor(() => held?.guest ?? null),
        name,
        playerId,
      ) ?? null
    if (taken === null) return false
    held = { playerId: taken, name, place, onSentAway, guest: null, heardAt: this.now() - silentMs }
    this.held = [...this.held, held]
    // At once, or their hero would stand on the map for a moment.
    this.lookAfter(held, this.now())
    return true
  }

  /** Who sits at the door now (`HostDevicesOptions.onGuests`). No other seat of the run waits for anybody. */
  doorKeeps(places: readonly GuestSeat[]): void {
    const isKept = ({ place }: Held) => places.some(({ seat }) => seat === place)
    for (const held of this.held) if (held.place !== undefined && !isKept(held)) this.release(held)
    this.expectOnly((place) => places.some(({ seat }) => seat === place))
  }

  /** Somebody looks on over `line` from now on. Returns what ends it; their line is not ours to close. */
  admit(line: PlayLine, options: GuestOptions = {}): () => void {
    // The door gave the place of somebody who is away to somebody else.
    if (!options.isBack) for (const held of this.waitingAt(options.place)) this.release(held)
    const guest: Guest = {
      ...options,
      line,
      out: new LongMessages(line),
      isAsking: false,
      wantsToPlay: false,
      isAwaited: options.isAwaited ?? false,
      held: null,
      hands: null,
      walkedMs: null,
      heardAt: this.now(),
      silence: new Silence(this.now()),
      run: null,
      isTold: false,
      readyFor: null,
      needs: NOTHING_NEEDED,
      homes: [],
      isAsked: false,
      brought: [],
      lacks: null,
      texts: new TextsMeanwhile(),
      isIn: false,
    }
    const stops = [
      line.events.on('message', ({ kind, payload }) => {
        guest.heardAt = this.now()
        guest.silence.end()
        if (kind === LOOK_ON_KIND)
          Object.assign(guest, { isAsking: true, isAwaited: false, wantsToPlay: lookOnIn(payload).plays })
        if (kind === READY_KIND) this.hearReady(guest, payload)
        if (kind === REPLY_KIND) this.hearReply(guest, replyIn(payload))
        if (kind === BAG_KIND) this.hearBag(guest, bagWordIn(payload))
        if (kind === SKIP_KIND) this.hearSkip(guest, skipWordIn(payload))
      }),
      line.events.on('fast-message', ({ kind, payload }) => {
        guest.heardAt = this.now()
        guest.silence.end()
        const hands = kind === HANDS_KIND ? handsIn(payload) : null
        if (hands && hands.scene === guest.run?.number) this.handsOf(guest).hear(hands, guest.heardAt)
      }),
      line.events.on('ended', () => {
        if (guest.place === undefined) this.unseat(guest)
        // Whether the seat waits is for the door to say, which hears of the end before us.
        if (guest.held) guest.held.guest = null
        guest.held = null
        forget()
      }),
    ]
    const forget = () => {
      this.guests.delete(guest)
      for (const stop of stops) stop.close()
      if (guest.isAwaited) this.offerSeats()
    }
    this.guests.add(guest)
    return () => {
      if (!this.guests.has(guest)) return
      this.unseat(guest)
      forget()
    }
  }

  /** Whoever has this hero has to go, or is not waited for any more. They hear why if they are there, and their line ends if its owner wants it so. */
  sendAway(playerId: string): void {
    const held = this.held.find((one) => one.playerId === playerId)
    if (!held) return
    // Also one who is back and has not asked for anything yet.
    const guest = held.guest ?? [...this.guests].find(({ place }) => place !== undefined && place === held.place)
    if (guest) {
      this.say(guest, SENT_AWAY_KIND, {})
      this.guests.delete(guest)
    }
    this.release(held)
    const { onSentAway } = guest ?? held
    onSentAway?.()
  }

  dispose(): void {
    this.stopHearing()
    for (const held of this.held) this.release(held)
    this.expectOnly(() => false)
    this.guests.clear()
  }

  /**
   * A map was changed while the run goes on. To everybody, whatever map they see: each has a
   * copy of every map, and comes to this one sooner or later. At once and on the sure
   * channel, so it is there before the step of this frame.
   */
  tellEdit(word: EditWord): void {
    for (const run of this.runs) if (run.mapId === word.mapId) run.watch.mapChanged()
    this.tellAll({ kind: EDIT_KIND, payload: word })
  }

  /** The same for the project or a sheet: what is made of it may be another body on every map. */
  tellGame(word: LineMessage): void {
    for (const run of this.runs) run.watch.mapChanged()
    this.tellAll(word)
  }

  private tellAll({ kind, payload }: LineMessage): void {
    // Between two runs there is nothing to see of it; the next one begins with its marks.
    if (this.runs.length === 0) return
    for (const guest of this.guests) if (guest.isTold) this.say(guest, kind, payload)
  }

  tick(nowMs = this.now()): void {
    this.words = new WeakMap()
    this.lookAtMaps(nowMs)
    this.follow(nowMs)
    // A door to a map that was played already began none, and the next one there may be another game's.
    if (this.host.isChanging?.() === false) this.doorsTo.clear()
    for (const run of this.runs) {
      this.tellHomes(run)
      this.tellStep(run, nowMs)
    }
    this.answer()
    for (const { silence } of this.guests) silence.look(nowMs)
    for (const held of this.held) this.lookAfter(held, nowMs)
    for (const run of this.runs) {
      if (!run.stands) continue
      this.letIn(run, nowMs)
      this.tellPlaces(run, nowMs)
    }
    for (const guest of this.guests) {
      guest.out.tick(nowMs)
      this.bring(guest)
    }
  }

  // ───────────────────────────────────────────────── who plays along

  private seat(guest: Guest): string | null {
    if (!guest.wantsToPlay) this.unseat(guest)
    else guest.held ??= this.returnTo(guest) ?? this.takeSeat(guest)
    return guest.held?.playerId ?? null
  }

  private unseat(guest: Guest): void {
    // What waits for them, too, whoever says that they do not want it.
    for (const held of guest.held ? [guest.held] : this.waitingAt(guest.place)) this.release(held)
    this.expectOnly((place) => place !== guest.place)
  }

  private expectOnly(isExpected: (place: number) => boolean): void {
    const left = [...this.expected].filter(([place]) => isExpected(place))
    if (left.length < this.expected.size) this.expects(new Map(left))
  }

  /** The seat that waited for them. */
  private returnTo(guest: Guest): Held | null {
    const [held = null] = this.waitingAt(guest.place)
    if (held) held.guest = guest
    return held
  }

  /** Whether those before them, who are still on their way, need every seat that is left. */
  private isLeftFor({ place }: Guest): boolean {
    if (place === undefined || !this.host.seats) return false
    const before = [...this.guests].filter((one) => one.isAwaited && (one.place ?? place) < place)
    return before.length > 0 && this.host.seats.left() <= before.length
  }

  /** Somebody we have kept a seat for does not come. Whoever looks on because of them asks once more, so to speak. */
  private offerSeats(): void {
    const looksOn = [...this.guests].filter(({ wantsToPlay, held }) => wantsToPlay && !held)
    const byPlace = looksOn.sort((a, b) => (a.place ?? 0) - (b.place ?? 0))
    for (const guest of byPlace.slice(0, this.host.seats?.left() ?? 0)) guest.isAsking = true
  }

  private takeSeat(guest: Guest): Held | null {
    if (this.isLeftFor(guest)) return null
    const { name = null, place, onSentAway } = guest
    let held: Held | null = null
    const through = this.handsFor(() => held?.guest ?? null)
    const before = place === undefined ? undefined : this.expected.get(place)
    const take = () => this.host.seats?.take(through, name, before) ?? null
    let playerId = take()
    if (playerId === null) {
      // Whoever is there goes before whoever is away, and before all who is away for longest.
      const [longest] = this.held.filter((one) => one.guest === null).sort((a, b) => a.heardAt - b.heardAt)
      if (longest) {
        this.release(longest)
        playerId = take()
      }
    }
    if (playerId === null) return null
    held = { playerId, name, place, onSentAway, guest, heardAt: guest.heardAt }
    this.held = [...this.held, held]
    this.expectOnly((one) => one !== place)
    return held
  }

  private waitingAt(place: number | undefined): Held[] {
    return place === undefined ? [] : this.held.filter((held) => held.guest === null && held.place === place)
  }

  private release(held: Held): void {
    this.held = this.held.filter((one) => one !== held)
    if (held.guest) held.guest.held = null
    held.guest = null
    this.host.seats?.leave(held.playerId)
  }

  private lookAfter(held: Held, nowMs: number): void {
    if (held.guest) held.heardAt = held.guest.heardAt
    const silentMs = nowMs - held.heardAt
    const isAway = held.guest === null || held.guest.silence.ms > AWAY_MS
    this.host.seats?.setAway(held.playerId, isAway ? silentMs : null)
  }

  /** What somebody says to a text or a question. Whether it is open, and their turn, is asked where every reply is (`isTheirTurn`). */
  private hearReply({ held, run }: Guest, reply: ReplyWord | null): void {
    const playerId = held?.playerId ?? null
    if (!reply || playerId === null || !run) return
    // Every scene counts its texts anew.
    if (reply.scene !== run.number || isRunPaused(run.scene)) return
    const { number, optionId } = reply
    const events = mapEventsOf(run.scene)
    if (optionId === undefined) events?.emit(EngineEvent.TEXT_READ, { number, playerId })
    else events?.emit(EngineEvent.ANSWER_PICKED, { number, optionId, playerId })
  }

  /** What somebody wants of their bag. Whether it is still in there is asked where every row is picked (`EventActionSystem`). */
  private hearBag({ held, run }: Guest, wish: BagWord | null): void {
    if (!wish || !held || wish.scene !== run?.number) return
    const { playerId } = held
    const { scene } = run
    // Their page says why not, a little later than it is so.
    if (isRunPaused(scene) || !heroOf(scene, playerId) || bagRefusal(scene, playerId)) return
    mapEventsOf(scene)?.emit(EngineEvent.BAG_ROW_PICKED, { row: wish.row, playerId })
  }

  /** Somebody wants to skip the scene. The rule is the one for a text: theirs, or nobody's. */
  private hearSkip({ held, run }: Guest, wish: SkipWord | null): void {
    if (!wish || !held || wish.scene !== run?.number) return
    const { playerId } = held
    const { scene, watch } = run
    if (isRunPaused(scene) || watch.skip()?.number !== wish.number || (whoseTurn(scene) ?? playerId) !== playerId)
      return
    mapEventsOf(scene)?.emit(EngineEvent.SKIP_REQUESTED, {})
  }

  /** They are ready for the scene, or get what they lack for it. */
  private hearReady(guest: Guest, payload: unknown): void {
    const { run } = guest
    const ready = run && readyIn(payload, guest.needs)
    if (!run || !ready || ready.scene !== run.number) return
    guest.isAsked = false
    if (ready.lacks) guest.lacks = ready.lacks
    else guest.readyFor = ready.scene
  }

  private bring(guest: Guest): void {
    const { run, lacks, out } = guest
    if (!run || !lacks || out.isBusy) return
    guest.lacks = null
    const word = this.wordFor(guest, run)
    const parts = markedParts(lacks, word.needs)
    // It would be no better the second time.
    if (parts.some((part) => guest.brought.includes(part))) return
    guest.brought = parts
    for (const { kind, payload } of this.host.bring?.(lacks) ?? []) this.say(guest, kind, payload)
    this.sayScene(guest, word)
  }

  private handsOf(guest: Guest): HandsIn {
    guest.hands ??= new HandsIn()
    return guest.hands
  }

  private handsFor(whose: () => Guest | null): LineHands {
    let meantForMs = 0
    return {
      // A hero moves in the step after the one that says how fast. That one may be longer,
      // and then they would go further than their player did.
      begin: (hero, elapsedMs) => {
        if (meantForMs > 0 && !hero.has(MoveRouteComponent)) {
          hero.vel.x *= meantForMs / elapsedMs
          hero.vel.y *= meantForMs / elapsedMs
        }
      },
      steer: (hero, step) => {
        meantForMs = step.elapsedMs
        const guest = whose()
        if (guest) this.steer(guest, hero, step)
      },
    }
  }

  private steer(guest: Guest, hero: Actor, { elapsedMs, isFree }: HandsStep): void {
    const input = hero.get(InputSourceComponent)
    const { hands } = guest
    // On another map since this frame they have not pressed anything yet.
    if (!input || !hands || hero.scene !== guest.run?.scene) return
    // The hero moves in the next step by what is asked for in this one, so they are where the last wish led.
    guest.walkedMs = hands.playedMs
    // Also while a scene has them: that time is over then.
    const wish = hands.next(elapsedMs, this.now())
    if (!isFree) {
      input.heading = null
      return
    }
    const { headingX, headingY, ...asked } = wish
    Object.assign(input, asked, { heading: { x: headingX, y: headingY } })
  }

  // ───────────────────────────────────────────────── what happens

  private hear(said: Said, from: MapEvents | null): void {
    const [type, event] = said
    if (type === EngineEvent.FRAME_SKIPPED) for (const run of this.runs) if (isSaidOn(run.scene, from)) run.jump()
    if (type === EngineEvent.TELEPORT_REQUESTED) this.doorsTo.add((event as EngineEventMap[typeof type]).targetMapId)
    if (!crosses(type, event)) return
    // What a new scene says is not told as a word of the one before.
    this.lookAtMaps(this.now())
    for (const run of this.runs) {
      if (!isSaidOn(run.scene, from)) continue
      if (this.isSeen(run)) run.hear(said)
      for (const guest of this.guests) if (guest.run === run && !guest.isIn) guest.texts.hear(said)
    }
  }

  /** Which game it is and where it is now, for those who ask. Whoever asks again begins anew. */
  private answer(): void {
    const asking = [...this.guests].filter((guest) => guest.isAsking)
    if (asking.length === 0) return
    const game = { version: PLAY_VERSION, game: this.host.gameId() }
    for (const guest of asking) {
      Object.assign(guest, { isAsking: false, isTold: true })
      const word: GameWord = { ...game, plays: this.seat(guest) }
      this.say(guest, GAME_KIND, word)
      this.show(guest, this.runOf(guest))
    }
  }

  /** Whether other maps are played than before: a door, a new game, a save, or none any more. */
  private lookAtMaps(atMs: number): void {
    const maps = this.host.maps().filter(({ scene }) => runIn(scene) !== null)
    if (maps.length === this.runs.length && maps.every(({ scene }, i) => runIn(scene) === this.runs[i].store)) return
    // An event may have brought us here, after the last tick.
    this.words = new WeakMap()
    const isOver = (run: LedRun) => !maps.some(({ scene }) => runIn(scene) === run.store)
    const over = this.runs.filter(isOver)
    const before = this.runs
    this.runs = maps.flatMap((map) => before.find(({ store }) => store === runIn(map.scene)) ?? this.begin(map) ?? [])
    for (const run of over) this.sayLastWords(run, this.whoSees(run), atMs)
    const isBegun = this.runs.some((run) => !before.includes(run))
    if (over.length === 0 && !isBegun) return
    // Whoever saw nothing sees the first map there is.
    for (const guest of this.guests) {
      if (guest.run && !over.includes(guest.run)) continue
      const run = this.runOf(guest)
      if (guest.run && run && before.includes(run)) this.lead(guest, run)
      else this.show(guest, run)
    }
  }

  /** `guest` goes on in a map that was played already, whatever became of the one they were on. */
  private lead(guest: Guest, run: LedRun): void {
    this.doorsTo.delete(run.mapId)
    this.show(guest, run, true)
  }

  private begin({ scene, map }: LedMap): LedRun | null {
    const store = runIn(scene)
    if (!store) return null
    const byDoor = this.doorsTo.delete(map.id)
    return new LedRun({ scene, map, store, byDoor, number: ++this.sceneNumber })
  }

  /** Whose hero is on another map now sees that one, though the one before goes on. */
  private follow(atMs: number): void {
    if (this.runs.length < 2) return
    for (const guest of this.guests) {
      const run = this.runOf(guest)
      if (!guest.run || !run || run === guest.run) continue
      this.sayLastWords(guest.run, [guest], atMs)
      this.lead(guest, run)
    }
  }

  /** The map `guest` should see: that of their hero, also while it waits for them. Without a hero anywhere they stay where they are. Whoever only looks on sees a map that is played, and not one somebody builds. */
  private runOf({ held, run }: Guest): LedRun | null {
    const { runs } = this
    const [shown = null] = runs
    if (runs.length < 2) return shown
    if (!held) return runs.find(({ scene }) => heroesIn(scene).length > 0) ?? shown
    const { playerId } = held
    const isTheirs = ({ scene }: LedRun) => heroOf(scene, playerId) !== null || waitedForOn(scene).includes(playerId)
    return runs.find(isTheirs) ?? (run && runs.includes(run) ? run : shown)
  }

  /** From now on `guest` sees `run`, from its beginning or anew. */
  private show(guest: Guest, run: LedRun | null, byDoor = run?.byDoor ?? false): void {
    Object.assign(guest, { run, byDoor, lacks: null, isIn: false, hands: null, walkedMs: null })
    // A map keeps its number, and may be another one when they are back.
    Object.assign(guest, { readyFor: null, brought: [], homes: run ? homesOf(run) : [] })
    guest.texts = new TextsMeanwhile(run ? this.host.open(run.scene) : [])
    if (guest.isTold) this.sayScene(guest, run ? this.wordFor(guest, run) : this.nothing())
  }

  /** Whoever has come along since may live on a map these have not, or have another one of. They hear of it before the friend comes. */
  private tellHomes(run: LedRun): void {
    for (const guest of this.guests) if (guest.run === run && guest.isIn) this.tellNewHomes(guest, run)
  }

  /** `true`: they were told, and have to answer first. */
  private tellNewHomes(guest: Guest, run: LedRun): boolean {
    const homes = homesOf(run)
    if (guest.isAsked || guest.lacks || homes.every((home) => guest.homes.includes(home))) return false
    Object.assign(guest, { homes, readyFor: null })
    this.sayScene(guest, this.wordFor(guest, run))
    return true
  }

  private sayScene(guest: Guest, word: SceneWord): void {
    guest.needs = word.needs
    guest.isAsked = word.map !== null
    this.say(guest, SCENE_KIND, word)
  }

  /** To whoever is in only the homes are said: their own map would be built anew around them. */
  private wordFor({ isIn, homes: [home, ...more], byDoor = false }: Guest, run: LedRun): SceneWord {
    if (!isIn || home === undefined) return { ...this.wordOf(run), byDoor }
    return { scene: run.number, atMs: this.now(), map: run.mapId, needs: this.host.marks(home, more), byDoor }
  }

  private wordOf(run: LedRun): SceneWord {
    const known = this.words.get(run)
    if (known) return known
    const { number: scene, mapId: id, byDoor } = run
    const word: SceneWord = {
      scene,
      atMs: this.now(),
      map: id,
      needs: this.host.marks(id, homesOf(run)),
      byDoor,
    }
    this.words.set(run, word)
    return word
  }

  private nothing(): SceneWord {
    return { scene: ++this.sceneNumber, atMs: this.now(), map: null, needs: NOTHING_NEEDED, byDoor: false }
  }

  // ───────────────────────────────────────────────── telling it

  private whoSees(run: LedRun): Guest[] {
    return [...this.guests].filter((guest) => guest.run === run && guest.isIn)
  }

  private isSeen(run: LedRun): boolean {
    for (const guest of this.guests) if (guest.run === run && guest.isIn) return true
    return false
  }

  /** What this frame has changed, to those who are in. */
  private tellStep(run: LedRun, atMs: number): void {
    if (!this.isSeen(run)) {
      run.forget()
      return
    }
    const step = run.step(atMs)
    if (step) for (const guest of this.whoSees(run)) this.say(guest, STEP_KIND, step)
  }

  /** `guests` do not see `run` any more. */
  private sayLastWords(run: LedRun, guests: readonly Guest[], atMs: number): void {
    const words = guests.some(({ isIn }) => isIn) ? run.lastWords(atMs) : null
    if (words) for (const guest of guests) if (guest.isIn) this.say(guest, STEP_KIND, words)
  }

  /** Whoever waits gets everything as it is right after the last step the others got, and the steps from here on. */
  private letIn(run: LedRun, atMs: number): void {
    const isWaiting = (guest: Guest) => guest.run === run && !guest.isIn && guest.readyFor === run.number
    const waiting = [...this.guests].filter((guest) => isWaiting(guest) && !this.tellNewHomes(guest, run))
    if (waiting.length === 0) return
    const whole = run.whole(atMs, this.host.open(run.scene))
    for (const guest of waiting) {
      // Before the whole of it: an app that does not know of this throws away what comes there.
      const said = guest.held && guest.texts.missed
      if (said) this.say(guest, STEP_KIND, { scene: run.number, atMs, said })
      guest.isIn = this.say(guest, WHOLE_KIND, whole)
    }
  }

  private tellPlaces(run: LedRun, atMs: number): void {
    const due = this.isSeen(run) ? run.duePlaces(atMs) : null
    if (!due) return
    for (const { line, walkedMs } of this.whoSees(run)) {
      const places = walkedMs === null ? due.places : { ...due.places, playedMs: Math.round(walkedMs) }
      if (due.isLong) line.send({ kind: STEP_KIND, payload: { scene: run.number, atMs, places } })
      else line.sendFast({ kind: PLACES_KIND, payload: places })
    }
  }

  /** `false` = more than any line takes, and the guest knows that they cannot look on. */
  private say({ out }: Guest, kind: string, payload: unknown): boolean {
    if (out.send({ kind, payload })) return true
    out.send({ kind: REFUSED_KIND, payload: {} })
    return false
  }
}

/** The other maps those live on who come along with anybody, as the record has it now. */
function homesOf({ store, mapId }: LedRun): string[] {
  return friendHomes(store.record).filter((home) => home !== mapId)
}
