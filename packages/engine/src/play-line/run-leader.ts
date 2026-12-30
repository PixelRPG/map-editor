import type { Scene } from 'excalibur'
import {
  type GameSaveRecord,
  GameSaveStateComponent,
  PausedComponent,
  PlayerSessionComponent,
} from '../components/index.ts'
import { friendsOf } from '../format/save-record.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import type { EngineBus } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import { LongMessages, type PlayLine } from './long-messages.ts'
import {
  GAME_KIND,
  type GameWord,
  LOOK_ON_KIND,
  packPlaces,
  PLACES_KIND,
  type Places,
  PLAY_VERSION,
  READY_KIND,
  readyIn,
  REFUSED_KIND,
  SCENE_KIND,
  type SceneWord,
  type Step,
  STEP_KIND,
  type Whole,
  WHOLE_KIND,
} from './messages.ts'
import { openAfter } from './open-moments.ts'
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
  /** `gameMark` of the project the run plays. */
  gameMark(): string
  /** `mapMark` of one of its maps. */
  mapMark(mapId: string): string
}

interface Guest {
  readonly line: PlayLine
  readonly out: LongMessages
  /** They have asked, and get their answer with the next {@link RunLeader.tick}; however often they ask, one. */
  isAsking: boolean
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
}

/**
 * Tells everybody who looks on what happens in the run on this device. It only
 * watches: nothing a guest says can change the run, nobody is waited for,
 * and whoever leaves is not missed.
 *
 * Call {@link tick} after every update of the scene, and now and then where a hidden page has none.
 */
export class RunLeader {
  private readonly guests = new Set<Guest>()
  private readonly stopHearing: () => void
  private run: LedRun | null = null
  private open: readonly Said[] = []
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
    this.stopHearing = host.events.hearAll((type, event) => this.hear([type, event] as unknown as Said))
  }

  /** How many are there, whether they see something yet or not. */
  get guestCount(): number {
    return this.guests.size
  }

  /** Somebody looks on over `line` from now on. Returns what ends it; their line is not ours to close. */
  admit(line: PlayLine): () => void {
    const guest: Guest = {
      line,
      out: new LongMessages(line),
      isAsking: false,
      isTold: false,
      readyFor: null,
      isIn: false,
    }
    const stops = [
      line.events.on('message', ({ kind, payload }) => {
        if (kind === LOOK_ON_KIND) guest.isAsking = true
        if (kind === READY_KIND) guest.readyFor = readyIn(payload)?.scene ?? null
      }),
      line.events.on('ended', () => leave()),
    ]
    const leave = () => {
      this.guests.delete(guest)
      for (const stop of stops) stop.close()
    }
    this.guests.add(guest)
    return leave
  }

  dispose(): void {
    this.stopHearing()
    this.guests.clear()
  }

  tick(nowMs = this.now()): void {
    this.lookAtScene()
    this.tellStep(nowMs)
    this.answer()
    const { run } = this
    if (run && this.stands(run)) {
      this.letIn(run, nowMs)
      this.tellPlaces(run, nowMs)
    }
    for (const guest of this.guests) guest.out.tick(nowMs)
  }

  // ───────────────────────────────────────────────── what happens

  private hear(said: Said): void {
    const [type, event] = said
    if (type === EngineEvent.FRAME_SKIPPED) this.jumps++
    if (type === EngineEvent.TELEPORT_REQUESTED) this.isByDoor = true
    if (!crosses(type, event)) return
    // What a new scene says is not told as a word of the one before.
    this.lookAtScene()
    this.open = openAfter(this.open, said)
    // A copy: whoever said it may write into it afterwards.
    if (this.someoneIsIn()) this.said.push(JSON.parse(JSON.stringify(said)) as Said)
  }

  /** Which game it is and where it is now, for those who ask. Whoever asks again begins anew. */
  private answer(): void {
    const asking = [...this.guests].filter((guest) => guest.isAsking)
    if (asking.length === 0) return
    const game: GameWord = { version: PLAY_VERSION, game: this.host.gameMark() }
    const scene = this.run ? this.wordOf(this.run) : this.nothing()
    for (const guest of asking) {
      Object.assign(guest, { isAsking: false, isTold: true, isIn: false, readyFor: null })
      this.say(guest, GAME_KIND, game)
      this.say(guest, SCENE_KIND, scene)
    }
  }

  /** Whether another run is on the screen than before: a door, a new game, a save, or none any more. */
  private lookAtScene(): void {
    const { scene, map } = this.host.scene() ?? {}
    const store = scene && isRuntimeModeActive(scene) ? SessionState.get(scene, GameSaveStateComponent) : null
    if ((store ?? null) === (this.run?.store ?? null)) return
    // The last words of the scene that is left; its bodies may be gone already.
    this.tellStep(this.now(), true)
    this.open = []
    this.run = null
    if (scene && map && store) {
      this.run = {
        number: ++this.sceneNumber,
        store,
        watch: new SceneWatch(scene, map),
        byDoor: this.isByDoor,
        mapId: map.id,
        word: null,
        sentRevision: store.revision,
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
      homes: homesIn(store.record).filter((home) => home !== id),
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
    const cast = isLast ? null : run.watch.newCast()
    const view = isLast ? null : run.watch.newView()
    if (!isNew && said.length === 0 && !cast && !view) return
    const step: Step = {
      scene: run.number,
      atMs,
      ...(isNew && { record: run.store.record }),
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
    watch.newCast()
    watch.newView()
    const whole: Omit<Whole, 'places'> = {
      scene: run.number,
      atMs,
      record: store.record,
      cast: watch.cast(),
      view: watch.view(),
      open: this.open,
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
    for (const { isIn, line } of this.guests) {
      if (!isIn) continue
      if (isLong) line.send({ kind: STEP_KIND, payload: { scene: run.number, atMs, places: payload } })
      else line.sendFast({ kind: PLACES_KIND, payload })
    }
  }

  private places(run: LedRun, atMs: number): Places {
    return { scene: run.number, number: ++this.placesNumber, atMs, jumps: this.jumps, all: run.watch.places() }
  }

  /** `false` = more than any line takes, and the guest knows that they cannot look on. */
  private say({ out }: Guest, kind: string, payload: unknown): boolean {
    if (out.send({ kind, payload })) return true
    out.send({ kind: REFUSED_KIND, payload: {} })
    return false
  }
}

/** The maps those live on who come along with anybody. */
function homesIn({ players }: GameSaveRecord): string[] {
  return [...new Set(Object.values(players).flatMap((player) => friendsOf(player).map(({ mapId }) => mapId)))]
}
