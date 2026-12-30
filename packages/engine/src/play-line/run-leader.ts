import type { Actor, Scene } from 'excalibur'
import {
  type GameSaveStateComponent,
  InputSourceComponent,
  MoveRouteComponent,
  PausedComponent,
  PlayerSessionComponent,
} from '../components/index.ts'
import { bagRefusal } from '../services/bag-refusal.ts'
import { friendHomes } from '../services/friend-home.ts'
import { heroOf } from '../services/heroes.ts'
import type { HandsStep, LineHands } from '../services/line-hands.ts'
import type { GuestSeat } from '../sync/guest-seats.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { whoseTurn } from '../services/whose-turn.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { type EngineBus, isSaidOn, mapEventsOf } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import { HANDS_KIND, handsIn } from './hands.ts'
import { HandsIn } from './hands-in.ts'
import { LongMessages, type PlayLine } from './long-messages.ts'
import {
  BAG_KIND,
  type BagWord,
  bagWordIn,
  GAME_KIND,
  type GameWord,
  LOOK_ON_KIND,
  lookOnIn,
  packPlaces,
  PLACES_KIND,
  type Places,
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
  type Step,
  STEP_KIND,
  type Whole,
  WHOLE_KIND,
} from './messages.ts'
import { runIn } from './open-moments.ts'
import { SceneWatch } from './scene-watch.ts'
import { crosses, type Said } from './what-crosses.ts'

/** Twenty states a second. */
export const PLACES_EVERY_MS = 50
/** While nothing moves it is only a sign of life. */
const STILL_EVERY_MS = 500
/** With more bodies than fit into one fast message they go over the sure channel, and not that often. */
const MANY_EVERY_MS = 250
/** What a line takes as a fast message, with room for its frame. */
const MAX_FAST_LENGTH = 15_000

/** What {@link RunLeader} needs of the game it leads. */
export interface LeadHost {
  readonly events: EngineBus
  /** What is on the screen, and the map of it; `null` while nothing is. */
  scene(): { readonly scene: Scene; readonly map: MapData } | null
  /** What is open on that screen (`OpenMoments`). */
  open(): readonly Said[]
  /** `gameMark` of the project the run plays. */
  gameMark(): string
  /** `mapMark` of one of its maps. */
  mapMark(mapId: string): string
  /** Who can play along; absent = everybody only looks on. */
  readonly seats?: GuestSeats
}

/** Where those sit who play along. */
export interface GuestSeats {
  /** How many more find room. */
  left(): number
  /** A hero for one more, steered through these: whose it is, `null` = there is no room. */
  take(through: LineHands, name: string | null): string | null
  /** They will not come back. */
  leave(playerId: string): void
  /** For so long nothing has come from them; `null` = they are there. */
  setAway(playerId: string, ms: number | null): void
}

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
  /** They were told which game it is, so they hear of its scenes. */
  isTold: boolean
  /** The scene they have built and wait for the state of. */
  readyFor: number | null
  /** They have the whole state of the scene that is on, so they get its steps. */
  isIn: boolean
}

/** The run in one scene, from its beginning to the next door. */
interface LedRun {
  readonly number: number
  /** Another one = another run, or another map: each has its own. */
  readonly store: GameSaveStateComponent
  readonly watch: SceneWatch
  readonly byDoor: boolean
  readonly mapId: string
  /** Made for the first who asks: it takes a look at the whole map. */
  word: SceneWord | null
  sentRevision: number
  sentPlaying: number
}

/**
 * Tells everybody who looks on what happens in the run on this device, and
 * walks the heroes of those who play along by what they press, and takes their
 * replies in a talk that is theirs, what they want of their own bag and a skip of a scene that is theirs. Nothing else a guest says can
 * change the run, nobody is waited for, and whoever leaves is not missed.
 *
 * Call {@link tick} after every update of the scene, and now and then where a hidden page has none.
 */
export class RunLeader {
  private readonly guests = new Set<Guest>()
  /** Every seat of the run that is a guest's, in the order they were taken. */
  private held: Held[] = []
  private readonly stopHearing: () => void
  private run: LedRun | null = null
  private said: Said[] = []
  private isByDoor = false
  private jumps = 0
  private placesNumber = 0
  private placesAtMs = Number.NEGATIVE_INFINITY
  /** Not from 1: somebody who comes back to a game that was begun anew must not take its scene for theirs. */
  private sceneNumber = Math.floor(Math.random() * 1e6) * 100

  constructor(
    private readonly host: LeadHost,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.stopHearing = host.events.hearAll((type, event, from) => {
      // Only of the map it leads: what happens on another one is not told as if it were here.
      if (isSaidOn(host.scene()?.scene, from)) this.hear([type, event] as unknown as Said)
    })
  }

  /** How many are there, whether they see something yet or not. */
  get guestCount(): number {
    return this.guests.size
  }

  /** Whether nobody is there and nobody is waited for. */
  get isIdle(): boolean {
    return this.guests.size === 0 && this.held.length === 0
  }

  /** Who sits at the door now (`HostDevicesOptions.onGuests`). No other seat of the run waits for anybody. */
  doorKeeps(places: readonly GuestSeat[]): void {
    const isKept = ({ place }: Held) => places.some(({ seat }) => seat === place)
    for (const held of this.held) if (held.place !== undefined && !isKept(held)) this.release(held)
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
      isTold: false,
      readyFor: null,
      isIn: false,
    }
    const stops = [
      line.events.on('message', ({ kind, payload }) => {
        guest.heardAt = this.now()
        if (kind === LOOK_ON_KIND)
          Object.assign(guest, { isAsking: true, isAwaited: false, wantsToPlay: lookOnIn(payload).plays })
        if (kind === READY_KIND) guest.readyFor = readyIn(payload)?.scene ?? null
        if (kind === REPLY_KIND) this.hearReply(guest, replyIn(payload))
        if (kind === BAG_KIND) this.hearBag(guest, bagWordIn(payload))
        if (kind === SKIP_KIND) this.hearSkip(guest, skipWordIn(payload))
      }),
      line.events.on('fast-message', ({ kind, payload }) => {
        guest.heardAt = this.now()
        const hands = kind === HANDS_KIND ? handsIn(payload) : null
        if (hands && hands.scene === this.run?.number) this.handsOf(guest).hear(hands, guest.heardAt)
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
    this.guests.clear()
  }

  tick(nowMs = this.now()): void {
    this.lookAtScene()
    this.tellStep(nowMs)
    this.answer()
    for (const held of this.held) this.lookAfter(held, nowMs)
    const { run } = this
    if (run && this.stands(run)) {
      this.letIn(run, nowMs)
      this.tellPlaces(run, nowMs)
    }
    for (const guest of this.guests) guest.out.tick(nowMs)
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
    const take = () => this.host.seats?.take(through, name) ?? null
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
    const isAway = held.guest === null || silentMs > AWAY_MS
    this.host.seats?.setAway(held.playerId, isAway ? silentMs : null)
  }

  /** What somebody says to a text or a question. Whether it is open, and their turn, is asked where every reply is (`isTheirTurn`). */
  private hearReply({ held }: Guest, reply: ReplyWord | null): void {
    const playerId = held?.playerId ?? null
    const { run } = this
    if (!reply || playerId === null || !run) return
    // Every scene counts its texts anew.
    if (reply.scene !== run.number || isRunPaused(run.watch.scene)) return
    const { number, optionId } = reply
    const events = mapEventsOf(run.watch.scene)
    if (optionId === undefined) events?.emit(EngineEvent.TEXT_READ, { number, playerId })
    else events?.emit(EngineEvent.ANSWER_PICKED, { number, optionId, playerId })
  }

  /** What somebody wants of their bag. Whether it is still in there is asked where every row is picked (`EventActionSystem`). */
  private hearBag({ held }: Guest, wish: BagWord | null): void {
    const { run } = this
    if (!wish || !held || wish.scene !== run?.number) return
    const { playerId } = held
    const { scene } = run.watch
    // Their page says why not, a little later than it is so.
    if (isRunPaused(scene) || !heroOf(scene, playerId) || bagRefusal(scene, playerId)) return
    mapEventsOf(scene)?.emit(EngineEvent.BAG_ROW_PICKED, { row: wish.row, playerId })
  }

  /** Somebody wants to skip the scene. The rule is the one for a text: theirs, or nobody's. */
  private hearSkip({ held }: Guest, wish: SkipWord | null): void {
    const { run } = this
    if (!wish || !held || wish.scene !== run?.number) return
    const { playerId } = held
    const { watch } = run
    const { scene } = watch
    if (isRunPaused(scene) || watch.skip()?.number !== wish.number || (whoseTurn(scene) ?? playerId) !== playerId)
      return
    mapEventsOf(scene)?.emit(EngineEvent.SKIP_REQUESTED, {})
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
    if (!input || !hands) return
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

  private hear(said: Said): void {
    const [type, event] = said
    if (type === EngineEvent.FRAME_SKIPPED) this.jumps++
    if (type === EngineEvent.TELEPORT_REQUESTED) this.isByDoor = true
    if (!crosses(type, event)) return
    // What a new scene says is not told as a word of the one before.
    this.lookAtScene()
    // A copy: whoever said it may write into it afterwards.
    if (this.someoneIsIn()) this.said.push(JSON.parse(JSON.stringify(said)) as Said)
  }

  /** Which game it is and where it is now, for those who ask. Whoever asks again begins anew. */
  private answer(): void {
    const asking = [...this.guests].filter((guest) => guest.isAsking)
    if (asking.length === 0) return
    const game = { version: PLAY_VERSION, game: this.host.gameMark() }
    const scene = this.run ? this.wordOf(this.run) : this.nothing()
    for (const guest of asking) {
      Object.assign(guest, { isAsking: false, isTold: true, isIn: false, readyFor: null, hands: null, walkedMs: null })
      const word: GameWord = { ...game, plays: this.seat(guest) }
      this.say(guest, GAME_KIND, word)
      this.say(guest, SCENE_KIND, scene)
    }
  }

  /** Whether another run is on the screen than before: a door, a new game, a save, or none any more. */
  private lookAtScene(): void {
    const { scene, map } = this.host.scene() ?? {}
    const store = runIn(scene)
    if (store === (this.run?.store ?? null)) return
    // The last words of the scene that is left; its bodies may be gone already.
    this.tellStep(this.now(), true)
    this.run = null
    for (const guest of this.guests) Object.assign(guest, { hands: null, walkedMs: null })
    if (scene && map && store) {
      this.run = {
        number: ++this.sceneNumber,
        store,
        watch: new SceneWatch(scene, map),
        byDoor: this.isByDoor,
        mapId: map.id,
        word: null,
        sentRevision: store.revision,
        sentPlaying: store.playing,
      }
      this.isByDoor = false
    }
    if (this.guests.size === 0) return
    const word = this.run ? this.wordOf(this.run) : this.nothing()
    for (const guest of this.guests) {
      guest.isIn = false
      if (guest.isTold) this.say(guest, SCENE_KIND, word)
    }
  }

  private wordOf(run: LedRun): SceneWord {
    const { number: scene, store, mapId: id, byDoor } = run
    run.word ??= {
      scene,
      atMs: this.now(),
      map: { id, mark: this.host.mapMark(id) },
      homes: friendHomes(store.record).filter((home) => home !== id),
      byDoor,
    }
    return run.word
  }

  private nothing(): SceneWord {
    return { scene: ++this.sceneNumber, atMs: this.now(), map: null, homes: [], byDoor: false }
  }

  private someoneIsIn(): boolean {
    for (const guest of this.guests) if (guest.isIn) return true
    return false
  }

  /** Its systems have set it up: before that nobody is on it. */
  private stands({ watch }: LedRun): boolean {
    return SessionState.get(watch.scene, PlayerSessionComponent) !== null
  }

  // ───────────────────────────────────────────────── telling it

  /** What this frame has changed, to those who are in. `isLast`: of the scene that is left only the words are told. */
  private tellStep(atMs: number, isLast = false): void {
    const { run, said } = this
    if (said.length > 0) this.said = []
    if (!run || !this.someoneIsIn()) return
    const isNew = run.store.revision !== run.sentRevision
    run.sentRevision = run.store.revision
    const { playing } = run.store
    const isOtherNumber = playing !== run.sentPlaying
    run.sentPlaying = playing
    const cast = isLast ? null : run.watch.newCast()
    const view = isLast ? null : run.watch.newView()
    if (!isNew && said.length === 0 && !cast && !view) return
    const step: Step = {
      scene: run.number,
      atMs,
      ...(isNew && { record: run.store.record }),
      ...(isOtherNumber && { playing }),
      ...(cast && { cast }),
      ...(view && { view }),
      ...(said.length > 0 && { said }),
    }
    const payload = cast ? { ...step, places: packPlaces(this.places(run, atMs)) } : step
    for (const guest of this.guests) if (guest.isIn) this.say(guest, STEP_KIND, payload)
  }

  /** Whoever waits gets everything as it is right after the last step the others got, and the steps from here on. */
  private letIn(run: LedRun, atMs: number): void {
    const waiting = [...this.guests].filter((guest) => !guest.isIn && guest.readyFor === run.number)
    if (waiting.length === 0) return
    const { watch, store } = run
    // Those who are in have been told already; if nobody is, it counts from here.
    run.sentRevision = store.revision
    run.sentPlaying = store.playing
    watch.newCast()
    watch.newView()
    const whole: Omit<Whole, 'places'> = {
      scene: run.number,
      atMs,
      record: store.record,
      playing: store.playing,
      cast: watch.cast(),
      view: watch.view(),
      open: this.host.open(),
    }
    const payload = { ...whole, places: packPlaces(this.places(run, atMs)) }
    for (const guest of waiting) guest.isIn = this.say(guest, WHOLE_KIND, payload)
  }

  private tellPlaces(run: LedRun, atMs: number): void {
    if (!this.someoneIsIn()) return
    const isStill = SessionState.get(run.watch.scene, PausedComponent) !== null
    const passed = atMs - this.placesAtMs
    // A frame comes when it comes: half of one early is nearer than half of one late.
    if (passed < (isStill ? STILL_EVERY_MS : PLACES_EVERY_MS) - 8) return
    const payload = packPlaces(this.places(run, atMs))
    const isLong = JSON.stringify(payload).length > MAX_FAST_LENGTH
    if (isLong && passed < MANY_EVERY_MS) return
    this.placesAtMs = atMs
    for (const { isIn, line, walkedMs } of this.guests) {
      if (!isIn) continue
      const places = walkedMs === null ? payload : { ...payload, playedMs: Math.round(walkedMs) }
      if (isLong) line.send({ kind: STEP_KIND, payload: { scene: run.number, atMs, places } })
      else line.sendFast({ kind: PLACES_KIND, payload: places })
    }
  }

  private places(run: LedRun, atMs: number): Places {
    const { jumps } = this
    return { scene: run.number, number: ++this.placesNumber, atMs, jumps, playedMs: null, all: run.watch.places() }
  }

  /** `false` = more than any line takes, and the guest knows that they cannot look on. */
  private say({ out }: Guest, kind: string, payload: unknown): boolean {
    if (out.send({ kind, payload })) return true
    out.send({ kind: REFUSED_KIND, payload: {} })
    return false
  }
}
