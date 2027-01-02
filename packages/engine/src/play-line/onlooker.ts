import type { Scene } from 'excalibur'
import { AskStateComponent } from '../components/ask-state.component.ts'
import { LedSkipComponent } from '../components/led-skip.component.ts'
import { LooksOnComponent } from '../components/looks-on.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { type GameEnding, GameOverStateComponent } from '../components/game-over-state.component.ts'
import type { GameSaveRecord } from '../format/save-record.ts'
import { holdEndedRun, RUN_OVER_QUIET_MS } from '../services/run-over.ts'
import { type LocalizedText, playedText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import type { EngineBus } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import type { LineHands } from '../services/line-hands.ts'
import type { LineMessage } from '../sync/device-line.ts'
import { CalmToRead } from './calm-to-read.ts'
import { type GameMarks, type Lacks, lacksOf, markedParts } from './game-marks.ts'
import { Glide } from './glide.ts'
import { HANDS_KIND } from './hands.ts'
import type { InOrder } from './in-order.ts'
import { LedScene, type LedWorld } from './led-scene.ts'
import { LongMessagesIn, type PlayLine } from './long-messages.ts'
import {
  BAG_KIND,
  type BagWord,
  EDIT_KIND,
  type EditWord,
  editWordIn,
  GAME_KIND,
  gameWordIn,
  type LookOn,
  LOOK_ON_KIND,
  type Place,
  PLACES_KIND,
  placesIn,
  PLAY_VERSION,
  PROJECT_KIND,
  READY_KIND,
  type Ready,
  REFUSED_KIND,
  REPLY_KIND,
  type ReplyWord,
  SCENE_KIND,
  SENT_AWAY_KIND,
  type SceneWord,
  sceneWordIn,
  SHEET_KIND,
  SKIP_KIND,
  type SkipWord,
  type Step,
  STEP_KIND,
  stepIn,
  type Places,
  type View,
  type Whole,
  WHOLE_KIND,
  wholeIn,
} from './messages.ts'
import { type Holds, OnlookerPages } from './onlooker-pages.ts'
import { OwnHero } from './own-hero.ts'
import { OwnLoad } from './own-load.ts'
import { PressMeanwhile } from './press-meanwhile.ts'
import { PlayClock } from './play-clock.ts'
import { Silence } from './silence.ts'
import { UnreadTexts } from './unread-texts.ts'
import type { Said } from './what-crosses.ts'

/** Why somebody cannot look on, or not any more (`sent-away`). The words for it belong to whoever has the screen. */
export type LookOnProblem = 'other-app' | 'other-game' | 'too-long' | 'sent-away' | 'failed'

/** What {@link Onlooker} needs of the game that shows the run. */
export interface LookOnHost {
  readonly events: EngineBus
  /**
   * A map is made ready, changed and shown, and a sheet read, in the order the leader said it: an edit that overtook
   * the look at a map would give it a mark the leader did not say. The same one for every line to them, see {@link InOrder}.
   */
  readonly order: InOrder
  /** The id of the project that is open here. */
  gameId(): string
  /** Have the maps of these at hand, and say what there is here of all of it. */
  prepare(needs: GameMarks): GameMarks | Promise<GameMarks>
  /** The leader changed the project or a sheet, or brings what was missing ({@link PROJECT_KIND}, {@link SHEET_KIND}). Absent = nothing is taken here. */
  take?(word: LineMessage): void | Promise<void>
  /**
   * Show that map in a scene that looks on, made from this record. `begin` is
   * called once its systems have set it up, before its first frame.
   */
  show(start: LookOnStart): void | Promise<void>
  /** Let the keys of this device go through these to the hero of `playerId`. Returns what ends it. Absent = nobody can play here. */
  steer?(playerId: string, through: LineHands): () => void
  /**
   * The leader changed that map: do the same to the copy of it here, shown or not.
   * Throws when it cannot. Absent = no edit is taken here, and one that comes is passed over.
   */
  edit?(word: EditWord): void | Promise<void>
}

export interface LookOnStart {
  readonly mapId: string
  readonly byDoor: boolean
  readonly record: GameSaveRecord
  /** The player at this device; `null` = they only look on. */
  readonly plays: string | null
  /** The hero one watches who plays none. */
  readonly watches: string | null
  /** How many play now. */
  readonly playing: number
  readonly begin: (scene: Scene, world: LedWorld) => void
}

/** So long the picture of before stays while the next map is built: a page for less would only flash. */
const PATIENCE_MS = 300
/** Nothing was heard for so long: the picture is not the game any more. */
const SILENCE_MS = 2000
/** So long one sees which answer it was. */
const ANSWER_SHOWN_MS = 500
/** What comes that much too late is no sound any more, but a heap of them. */
const LATE_MS = 1000

/** They are over in the moment they are said, and leave nothing behind. */
const MOMENTS: ReadonlySet<EngineEvent> = new Set([
  EngineEvent.PLAY_SFX_REQUESTED,
  EngineEvent.SIGN_REQUESTED,
  EngineEvent.ATTACK_SWUNG,
  EngineEvent.THING_THROWN,
  EngineEvent.THING_HIT,
  EngineEvent.THING_BROKE,
  EngineEvent.DAMAGE_DEALT,
  EngineEvent.ITEM_PICKED_UP,
])

interface Due {
  readonly atMs: number
  readonly run: () => void
}

/**
 * Shows the run another device leads, a little late and never ahead of it, but for
 * the hero of whoever plays along here, who goes at once ({@link OwnHero}) with what they carry ({@link OwnLoad}). It
 * says when it has built a map and what they press; whatever comes is checked first, and what
 * makes no sense is as if it had not come. For a new line to the same leader make a new one:
 * the last picture stays till the new one stands.
 *
 * Call {@link tick} before every update of the scene and {@link tell} after it, in a pause too.
 */
export class Onlooker {
  private readonly stops: { close(): void }[]
  private readonly parts = new LongMessagesIn()
  private readonly clock = new PlayClock()
  private readonly glide = new Glide()
  /** `isGiven`: its whole state has come, so it is shown or being built. */
  private scene: { number: number; mapId: string | null; byDoor: boolean; isGiven: boolean } | null = null
  private led: LedScene | null = null
  private pages: OnlookerPages | null = null
  private view: View | null = null
  /** What holds the leader up now, which the picture shows a little later. */
  private newestView: View | null = null
  private own: OwnHero | null = null
  private load: OwnLoad | null = null
  /** What they press while there is no map to press it on. */
  private meanwhile: PressMeanwhile | null = null
  private letGo: (() => void) | null = null
  private _plays: string | null = null
  private over: { ending: GameEnding | null; since: number } | null = null
  private due: Due[] = []
  /** Nothing more is played before then, though it is due: an answer is being shown. */
  private restsUntil = Number.NEGATIVE_INFINITY
  /** Whoever plays along reads what was read before their map was there. Who only looks on may have no hands for it. */
  private readonly texts = new UnreadTexts({
    say: (said) => this.sayOfBox(said),
    isRead: () => (this.led && SessionState.get(this.led.scene, DialogueStateComponent))?.isRead ?? true,
    keep: () => {
      const box = this.led && SessionState.get(this.led.scene, DialogueStateComponent)
      if (box) box.isOwn = true
    },
  })
  private readonly calm = new CalmToRead(() => this.now())
  /** The question somebody here has answered last. */
  private answered: number | null = null
  private readonly silence: Silence
  /** Since when the picture is that of a scene the leader has left; `null` = it is not. */
  private waitsSince: number | null
  private say = (text: LocalizedText) => playedText(text, undefined, undefined)
  private _problem: LookOnProblem | null = null
  /** What they asked for the last time, for the scene they are on the way to, each part with its mark. */
  private asked: readonly string[] = []
  /** The scene that is on takes more than there is here, like the home of somebody who came along. */
  private lacksMore = false

  constructor(
    private readonly host: LookOnHost,
    private readonly line: PlayLine,
    private readonly now: () => number = () => performance.now(),
    /** Ask for a hero of one's own. */
    wantsToPlay = false,
  ) {
    this.waitsSince = now()
    this.silence = new Silence(this.waitsSince)
    this.stops = [
      line.events.on('message', (message) => {
        this.silence.end()
        const whole = this.parts.take(message)
        if (whole) this.hear(whole.kind, whole.payload)
      }),
      line.events.on('fast-message', ({ kind, payload }) => {
        if (kind !== PLACES_KIND) return
        const places = placesIn(payload)
        if (!places) return
        this.silence.end()
        this.clock.hear(places.atMs, this.now())
        if (this.led && places.scene === this.scene?.number) this.hearPlaces(places)
      }),
    ]
    if (wantsToPlay) {
      const { events } = host
      this.stops.push(
        events.on(EngineEvent.TEXT_READ, ({ number }) => this.reply({ number })),
        events.on(EngineEvent.DIALOGUE_CLOSED, () => this.texts.closed()),
        events.on(EngineEvent.ANSWER_PICKED, ({ number, optionId }) => {
          this.answered = number
          this.reply({ number, optionId })
        }),
        events.on(EngineEvent.BAG_ROW_PICKED, ({ row }) => this.askOfBag(row)),
        events.on(EngineEvent.SKIP_REQUESTED, () => this.askToSkip()),
      )
    }
    // Now that somebody hears the answer: a line keeps nothing for later.
    const word: LookOn = { plays: wantsToPlay && host.steer !== undefined }
    line.send({ kind: LOOK_ON_KIND, payload: word })
  }

  /** `null` as long as nothing speaks against it. */
  get problem(): LookOnProblem | null {
    return this._problem
  }

  /** The player at this device; `null` = they only look on. */
  get plays(): string | null {
    return this._plays
  }

  /** Whether the picture is the run as it goes on now. */
  get isLooking(): boolean {
    return this.led !== null && this.waitsSince === null && this.silence.ms <= SILENCE_MS
  }

  /** The line is not ours to close, and the last picture stays. */
  dispose(): void {
    for (const stop of this.stops) stop.close()
    this.due = []
    this.loseHands()
  }

  tick(): void {
    const now = this.now()
    this.silence.look(now)
    const atMs = this.clock.at(now)
    if (this.led && atMs !== null) {
      // Who comes next may look like a picture that is still being read, or live on a map that is.
      if (!this.host.order.isBusy && !this.lacksMore) this.play(now, atMs)
      // One of the words may have ended it.
      const places = this.glide.at(atMs)
      const { led, own, glide } = this
      const newest = own ? glide.newest?.all : undefined
      const isLed = (place?: Place) => place !== undefined && (place.onFoot || place.restMs > 0)
      if (own) led?.leadOwn([places, newest ?? []].some((all) => isLed(led.placeOfOwn(all))))
      const { load } = this
      if (load) led?.place(load.correct(places, atMs), newest && load.correct(newest, atMs))
      else led?.place(places, newest)
    }
    this.meanwhile?.look()
    this.pages?.show(this.holds(now), this.say)
  }

  /** Say what the player here presses. */
  tell(): void {
    this.load?.look()
    const payload = this.own?.take()
    if (payload) this.line.sendFast({ kind: HANDS_KIND, payload })
  }

  /** The box stays until the leader has closed it: they may see it otherwise. */
  private reply(said: Omit<ReplyWord, 'scene'>): void {
    if (!this.scene) return
    const payload: ReplyWord = { scene: this.scene.number, ...said }
    this.line.send({ kind: REPLY_KIND, payload })
  }

  /** Nothing changes here: what comes of it is in the save record, and that comes from the leader. */
  private askOfBag(row: string): void {
    if (!this.scene) return
    const payload: BagWord = { scene: this.scene.number, row }
    this.line.send({ kind: BAG_KIND, payload })
  }

  /** Asked for once: the control is gone until the leader says that something else can be skipped. */
  private askToSkip(): void {
    const scene = this.led?.scene
    const skip = scene && SessionState.get(scene, LedSkipComponent)
    if (!scene || !skip || !this.scene) return
    SessionState.unset(scene, LedSkipComponent)
    const payload: SkipWord = { scene: this.scene.number, number: skip.number }
    this.line.send({ kind: SKIP_KIND, payload })
  }

  // ───────────────────────────────────────────────── what comes

  private hear(kind: string, payload: unknown): void {
    if (this._problem) return
    if (kind === GAME_KIND) this.checkGame(payload)
    else if (kind === REFUSED_KIND) this._problem = 'too-long'
    else if (kind === SENT_AWAY_KIND) this._problem = 'sent-away'
    else if (kind === SCENE_KIND) this.leave(payload)
    else if (kind === WHOLE_KIND) this.build(payload)
    else if (kind === STEP_KIND) this.hearStep(payload)
    else if (kind === EDIT_KIND) this.hearEdit(payload)
    else if (kind === PROJECT_KIND || kind === SHEET_KIND) this.hearGame({ kind, payload })
  }

  /**
   * The leader changed a map. What it changed is seen at once: the ground is nobody's to glide,
   * and a thing may be a wall. Who of the things is there the leader says with its next step.
   */
  private hearEdit(payload: unknown): void {
    const word = editWordIn(payload)
    if (word) this.follow(() => this.host.edit?.(word))
  }

  /** The project or a sheet of it is another one from now on. */
  private hearGame(word: LineMessage): void {
    this.follow(() => this.host.take?.(word))
  }

  private follow(edit: () => void | Promise<void>): void {
    this.host.order.next(
      edit,
      () => {},
      // The game here is not the leader's any more.
      () => {
        this._problem = 'failed'
      },
    )
  }

  private checkGame(payload: unknown): void {
    const word = gameWordIn(payload)
    if (!word || word.version !== PLAY_VERSION) this._problem = 'other-app'
    else if (word.game !== this.host.gameId()) this._problem = 'other-game'
    this._plays = this.host.steer ? (word?.plays ?? null) : null
  }

  private hearPlaces(places: Places): void {
    const last = this.glide.newest
    this.glide.hear(places)
    // One that was overtaken says nothing about where they are now.
    if (last && places.number <= last.number) return
    const there = this.led?.placeOfOwn(places.all)
    const isJump = last !== null && places.jumps !== last.jumps
    if (there) this.own?.hear({ ...there, playedMs: places.playedMs, isJump })
    this.load?.hear(places)
  }

  private loseHands(): void {
    this.letGo?.()
    this.letGo = null
    this.own = null
    this.load?.dispose()
    this.load = null
  }

  /** The leader is on another scene: say when its map is there, and what is another one here than there. */
  private leave(payload: unknown): void {
    const word = sceneWordIn(payload)
    if (!word) return
    if (this.scene?.isGiven && word.scene === this.scene.number) {
      // They are in it: it only takes more than it did.
      this.lacksMore = true
      this.haveReady(word)
      return
    }
    // The last words before the door are still to be heard, late or not.
    this.playAll()
    const { scene: number, map, byDoor } = word
    this.texts.leave(byDoor)
    // A map keeps its number, and may be another one when they are back.
    if (number !== this.scene?.number) this.asked = []
    this.scene = { number, mapId: map, byDoor, isGiven: false }
    this.lacksMore = false
    const { led, _plays: plays } = this
    if (led && plays !== null) this.meanwhile = new PressMeanwhile(led.scene, plays, this.now)
    this.led = null
    this.loseHands()
    this.waitsSince = this.now()
    if (map) this.haveReady(word)
    else this.meanwhile = null
  }

  /** Look at what there is here of all it takes, and say what is missing. */
  private haveReady({ scene: number, needs }: SceneWord): void {
    this.host.order.next(
      () => this.host.prepare(needs),
      (own) => {
        if (this.scene?.number === number) this.sayReady(number, needs, lacksOf(needs, own))
      },
      () => this.fail(number),
    )
  }

  /**
   * It was changed while the run went on, or they have an older one. What the leader just brought and is still
   * another one will never be the same; what has another mark by now was changed while that was on its way.
   */
  private sayReady(scene: number, needs: GameMarks, lacks: Lacks | null): void {
    const parts = lacks ? markedParts(lacks, needs) : []
    if (parts.some((part) => this.asked.includes(part))) {
      this._problem = 'other-game'
      return
    }
    this.asked = parts
    this.lacksMore &&= lacks !== null
    const ready: Ready = { scene, ...(lacks && { lacks }) }
    this.line.send({ kind: READY_KIND, payload: ready })
  }

  private build(payload: unknown): void {
    const whole = wholeIn(payload)
    const { scene } = this
    if (!whole || !scene || scene.mapId === null || whole.scene !== scene.number) return
    const [first] = whole.cast.others.flatMap(({ is }) => ('hero' in is ? [is.hero] : []))
    this.due = []
    scene.isGiven = true
    // Now, and not when the map stands: a step that comes while it is built knows better.
    this.newestView = whole.view
    this.glide.clear()
    this.clock.hear(whole.atMs, this.now())
    this.host.order.next(
      () =>
        this.host.show({
          mapId: scene.mapId ?? '',
          byDoor: scene.byDoor,
          record: whole.record,
          plays: this._plays,
          watches: first ?? null,
          playing: whole.playing,
          begin: (shown, world) => {
            if (this.scene === scene) this.begin(whole, new LedScene(shown, world, whole.since), world)
          },
        }),
      () => {},
      () => this.fail(scene.number),
    )
  }

  private begin(whole: Whole, led: LedScene, world: LedWorld): void {
    const { languages, locale } = world
    this.led = led
    const leader = this.line.otherName ?? null
    const looksOn = SessionState.get(led.scene, LooksOnComponent)
    if (looksOn) looksOn.leader = leader
    this.pages = new OnlookerPages(led.scene, leader ?? undefined)
    this.say = (text) => playedText(text, languages, locale)
    this.over = null
    this.answered = null
    this.waitsSince = null
    this.restsUntil = Number.NEGATIVE_INFINITY
    led.bring(whole.cast, whole.places.all)
    led.settle(whole.cast)
    led.place(whole.places.all)
    led.litter(whole.traces)
    this.glide.hear(whole.places)
    this.look(whole.view)
    this.takeHands(whole.scene, led, world)
    for (const said of whole.open) this.emit(said, false)
  }

  private takeHands(scene: number, led: LedScene, world: LedWorld): void {
    const { _plays: plays, host } = this
    if (plays === null || !host.steer) return
    const isHeld = () => {
      const { isLocked, isPaused, isTitle } = this.newestView ?? {}
      return isLocked === true || isPaused === true || isTitle === true
    }
    const isFree: LedScene['isFree'] = (hero, from, to) => this.led?.isFree(hero, from, to) ?? true
    this.own = new OwnHero(scene, isHeld, this.now, isFree)
    if (this.meanwhile?.isFresh) this.own.press()
    this.meanwhile = null
    this.letGo = host.steer(plays, this.own)
    this.load = new OwnLoad(led, world, plays, this.own)
  }

  private fail(number: number): void {
    if (this.scene?.number === number) this._problem = 'failed'
  }

  /** What one frame of the leader has changed, in the order it is to be seen. Steps come while the scene is built, too. */
  private hearStep(payload: unknown): void {
    const step = stepIn(payload)
    if (!step || step.scene !== this.scene?.number) return
    if (!this.scene.isGiven) {
      // Only what was read without them comes before the whole of it.
      if (this._plays !== null) for (const said of step.said ?? []) this.texts.hear(said)
      return
    }
    this.clock.hear(step.atMs, this.now())
    const later = (run: (led: LedScene) => void) =>
      this.due.push({
        atMs: step.atMs,
        run: () => {
          if (this.led) run(this.led)
        },
      })
    this.plan(step, later)
  }

  private plan(
    { record, playing, traces, cast, places, view, said, atMs }: Step,
    later: (run: (led: LedScene) => void) => void,
  ): void {
    if (places) this.hearPlaces(places)
    if (view) this.newestView = view
    // A condition, the mood and the music read the record, so it comes before the words that make somebody look.
    if (record) later((led) => led.remember(record))
    if (playing !== undefined) later((led) => led.count(playing))
    if (traces) later((led) => led.litter(traces))
    if (cast) later((led) => led.bring(cast, places?.all ?? []))
    if (view) later(() => this.look(view))
    for (const one of said ?? []) {
      if (one[0] === EngineEvent.ASK_ANSWERED) later(() => this.showAnswer(one[1].optionId))
      later(() => this.emit(one, this.isLate(atMs)))
    }
    // Who is gone was there while it was said: a hit has somebody it hits.
    if (cast) later((led) => led.settle(cast))
  }

  // ───────────────────────────────────────────────── what is seen of it

  private play(now: number, atMs: number): void {
    while (this.due.length > 0 && this.due[0].atMs <= atMs && now >= this.restsUntil) this.due.shift()?.run()
    const { _plays: plays, led } = this
    if (plays === null || this.over || now < this.restsUntil) return
    this.texts.next(this.view?.turn === plays, () => led === null || this.calm.isCalm(led.scene, plays))
  }

  private playAll(): void {
    if (this.led) for (const { run } of this.due.splice(0)) run()
    this.due = []
  }

  private isLate(atMs: number): boolean {
    const shown = this.clock.at(this.now())
    return shown !== null && shown - atMs > LATE_MS
  }

  private look(view: View): void {
    this.view = view
    this.led?.view(view)
  }

  private emit(said: Said, isLate: boolean): void {
    const [type, event] = said
    const { led } = this
    if (!led || (isLate && MOMENTS.has(type))) return
    // They have seen and heard their own when they pressed.
    if (type === EngineEvent.ATTACK_SWUNG && (event as { playerId: string }).playerId === this._plays) return
    if (type === EngineEvent.THING_THROWN && this.hasThrown(event as EngineEventMap[typeof type])) return
    if (this._plays !== null && this.texts.hear(said)) return
    if (type === EngineEvent.DAMAGE_DEALT && this.isOwn(event as EngineEventMap[typeof type])) this.calm.hurt()
    this.sayOfBox(said)
    if (type !== EngineEvent.GAME_OVER && type !== EngineEvent.ENDING_REACHED) return
    // Nobody reads on in a run that is over.
    this.texts.leave(false)
    led.say(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
    const ending = type === EngineEvent.ENDING_REACHED ? { text: (event as GameEnding).text } : null
    this.over = { ending, since: this.now() }
    SessionState.set(led.scene, new GameOverStateComponent(ending))
    holdEndedRun(led.scene)
  }

  private sayOfBox([type, event]: Said): void {
    // The box is ours, read or not, and closing it says that it is closed.
    if (type === EngineEvent.DIALOGUE_CLOSED) this.led?.say(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
    else this.led?.say(type, event as never)
  }

  private isOwn({ target }: EngineEventMap[EngineEvent.DAMAGE_DEALT]): boolean {
    return 'playerId' in target && target.playerId === this._plays
  }

  private hasThrown({ playerId, placementId }: EngineEventMap[EngineEvent.THING_THROWN]): boolean {
    return playerId === this._plays && this.load?.hasShown(placementId) === true
  }

  /** Show for a moment which answer it was. The question may not even be read yet. */
  private showAnswer(optionId: string): void {
    const scene = this.led?.scene
    const ask = scene && SessionState.get(scene, AskStateComponent)
    const box = scene && SessionState.get(scene, DialogueStateComponent)
    const index = ask?.ids.indexOf(optionId) ?? -1
    // Whoever has picked it knows.
    if (!ask || !box || index < 0 || ask.number === this.answered) return
    box.page = box.pages.length - 1
    box.revealed = Number.POSITIVE_INFINITY
    ask.highlight = index
    this.restsUntil = this.now() + ANSWER_SHOWN_MS
  }

  private holds(now: number): Holds | null {
    const { view, waitsSince } = this
    const over = this.over
    if (over) return now - over.since < RUN_OVER_QUIET_MS ? null : { by: 'over', ending: over.ending }
    if (waitsSince !== null && now - waitsSince > PATIENCE_MS) return { by: 'moment' }
    if (view?.isTitle) return { by: 'title' }
    if (this.silence.ms > SILENCE_MS) return { by: 'moment' }
    if (!view?.isPaused) return null
    return { by: view.isAsked ? 'question' : 'pause' }
  }
}
