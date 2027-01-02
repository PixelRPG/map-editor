import {
  type Actor,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { ArmedComponent } from '../components/armed.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { sitsOut } from '../services/heroes.ts'
import { type HintedPlayer, hintedPlayers } from '../services/hinted-players.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import type { HudLines, HudSlotValue } from '../components/hud-state.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { FigureLayersComponent } from '../components/figure-layers.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { SplashComponent } from '../components/splash.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { TriggerFiredComponent } from '../components/trigger-fired.component.ts'
import { followsHero, isBusy } from '../services/action-target.ts'
import { ACTION_WORDS, actionWord } from '../services/action-word.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { KEYS_BY_PART, PAD_BUTTON } from '../services/key-words.ts'
import { keyboardInUse } from '../services/keyboard-seen.ts'
import { openWaterAt } from '../services/open-water.ts'
import { isForABlow, readAhead } from '../services/other-button.ts'
import { pressTargets } from '../services/press.ts'
import { THROW_TILES } from '../services/throw-way.ts'
import type { TouchVerb } from '../services/touch-layout.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isPlayedHere, whenPlayTurns } from '../services/runtime-mode.ts'
import { touchInUse } from '../services/scene-touch.ts'
import { seatsOf } from '../services/seats.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import type { SkinIcon } from '../services/skin-sheet.ts'
import { adjacentTile, triggerAt } from '../services/trigger-at.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import { slotOfPlayer } from '../game-systems/hud-slot-spec.ts'
import { MAX_SEATS, type Seat } from '../utils/seats.ts'
import { type LocalizedText, playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot this system writes the action in reach to. */
export const ACTION_PROMPT_SLOT = 'prompt'
/** The slot beside it for what the attack button does there: it lifts what the action button reads out. */
export const OTHER_PROMPT_SLOT = 'other-prompt'

/** What is said about one thing, and on whom and what on the map. */
interface Prompt {
  readonly value: HudSlotValue
  readonly about: readonly Entity[]
}

/** What one player is told, and with which icon if it is not that of the slot. */
interface Said {
  readonly word: string
  readonly thing: Entity
  readonly icon?: SkinIcon
}

type PromptLine = HudLines['lines'][number]

/**
 * Names what the action button would do now, in the `prompt` HUD slot: the
 * word of the thing `TriggerSystem` would fire (`pressTargets`). Nothing in
 * reach, a run that holds the controls or a hero walked by a route leaves the
 * slot empty, and so does somebody who follows, unless the hero faces them:
 * they are always beside the hero.
 *
 * Somebody at a keyboard who has no button on the screen reads the key with it.
 *
 * Before a thing that is read and can be lifted, what the attack button does stands beside it
 * ({@link OTHER_PROMPT_SLOT}), but not while a blow goes first.
 *
 * Where several play here each has a word of their own, with their number and
 * their key ({@link slotOfPlayer}). Those who are at the same thing share one
 * prompt, that of the lowest number.
 *
 * An enemy who sees stars stays in sight beside it: a thing that has just hit them lies before them,
 * and has a word again at once.
 *
 * Right before a well or a fountain it waits till the water is calm again: it would lie on the splash.
 *
 * It looks when something it depends on has happened, not every frame: the
 * hero stepped or turned, a thing came, went, moved, was used or changed its
 * list, the controls were taken or given back, a run began, the language
 * changed. Several of these in one frame are one look, at the end of it.
 */
export class ActionPromptSystem extends System {
  /** After whatever moves the hero and the things, and before `HudSystem`, which is registered after it. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private things: Query<typeof TriggerComponent | typeof TileTransformComponent> | null = null
  private walkedHeroes: Query<typeof PlayerComponent | typeof MoveRouteComponent> | null = null
  private figures: Query<typeof FigureLayersComponent> | null = null
  private stale = true
  private seats: readonly Seat[] = []
  /** Heroes before a thing the other button could lift, and those of them whose blow goes first. */
  private readers: readonly Actor[] = []
  private forABlow: readonly Actor[] = []
  /** Who is busy with an enemy, and what flies. One that begins from where it stands changes no tile. */
  private busy: readonly Entity[] = []
  private splashes: Query<typeof SplashComponent> | null = null
  /** What flies, and the splashes there are. */
  private stirring: readonly Entity[] = []

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    /** The project's maps: a door to any other has nothing to enter. */
    private readonly mapIds?: readonly string[],
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
    /** Without it nobody is told of the other button, or of somebody behind a counter. */
    private readonly mapResource?: MapResource,
  ) {
    super()
  }

  /** Switch the language of the word; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
    this.stale = true
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    const { queryManager } = world
    this.things = queryManager.createQuery([TriggerComponent, TileTransformComponent])
    this.walkedHeroes = queryManager.createQuery([PlayerComponent, MoveRouteComponent])
    this.figures = queryManager.createQuery([FigureLayersComponent])
    this.splashes = queryManager.createQuery([SplashComponent])
    const resting = queryManager.createQuery([PlayerComponent, SitsOutComponent])
    const carrying = queryManager.createQuery([PlayerComponent, CarriesComponent])
    const armed = queryManager.createQuery([PlayerComponent, ArmedComponent])
    // A state that swaps a thing's list takes the old one off and puts the new one on.
    const lists = queryManager.createQuery([TriggerComponent, EventActionsComponent])
    // Who plays along hears of it only by this: `TRIGGER_FIRED` is said where the run is led.
    const spent = queryManager.createQuery([TriggerComponent, TriggerFiredComponent])

    const look = () => {
      this.stale = true
    }
    const lookForMine = ({ playerId }: { playerId: string }) => {
      if (this.players(scene).some((player) => player.playerId === playerId)) this.stale = true
    }
    for (const { entityAdded$, entityRemoved$ } of [
      this.things,
      this.walkedHeroes,
      resting,
      carrying,
      armed,
      lists,
      spent,
    ]) {
      entityAdded$.subscribe(look)
      entityRemoved$.subscribe(look)
      this.subscriptions.add(
        () => entityAdded$.unsubscribe(look),
        () => entityRemoved$.unsubscribe(look),
      )
    }
    this.subscriptions.add(
      whenPlayTurns(scene, look),
      SessionState.subscribe(scene, ControlLockComponent, look),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, lookForMine),
      this.events.on(EngineEvent.PLAYER_FACING_CHANGED, lookForMine),
      // Somebody was brought along, or is back beside the others.
      this.events.on(EngineEvent.PLAYER_ARRIVED, lookForMine),
      this.events.on(EngineEvent.NPC_TILE_CHANGED, look),
      this.events.on(EngineEvent.TRIGGER_FIRED, look),
      this.events.on(EngineEvent.THING_HIT, look),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) this.show(this.scene, ACTION_PROMPT_SLOT, [])
    if (this.scene) this.show(this.scene, OTHER_PROMPT_SLOT, [])
    this.scene = null
    this.things = null
    this.walkedHeroes = null
    this.figures = null
    this.splashes = null
  }

  public onUpdate(_elapsedMs: number): void {
    if (!this.scene) return
    this.lookForBusy()
    this.lookForSplashes()
    this.lookForBlows(this.scene)
    // Somebody else has the other half of the keyboard now, or all of it again.
    const seats = seatsOf(this.scene.engine)
    if (seats !== this.seats) this.stale = true
    this.seats = seats
    if (!this.stale) return
    this.stale = false
    const isQuiet = !isPlayedHere(this.scene) || SessionState.get(this.scene, ControlLockComponent) !== null
    const players = isQuiet ? [] : this.players(this.scene)
    this.readers = this.mapResource ? players.map(({ hero }) => hero).filter((hero) => this.isBeforeWords(hero)) : []
    this.lookForBlows(this.scene)
    this.show(
      this.scene,
      ACTION_PROMPT_SLOT,
      this.promptsFor(players, (player) => this.wordInReach(player)),
    )
    this.show(
      this.scene,
      OTHER_PROMPT_SLOT,
      this.promptsFor(players, (player) => this.wordOfOther(player)),
    )
    this.stale = false
  }

  private show(scene: Scene, slot: string, prompts: readonly (Prompt | undefined)[]): void {
    for (let i = 0; i < MAX_SEATS; i++) {
      setHudSlot(scene, slotOfPlayer(slot, i + 1), prompts[i]?.value ?? null, prompts[i]?.about)
    }
  }

  private isBeforeWords(hero: Actor): boolean {
    return this.scene !== null && readAhead(this.scene, this.mapResource, hero) !== null
  }

  /** An enemy who comes near or goes changes no tile, so it is asked in every frame, but only before such a thing. */
  private lookForBlows(scene: Scene): void {
    const { mapResource, readers } = this
    if (!mapResource || readers.length + this.forABlow.length === 0) return
    const now = readers.filter((hero) => isForABlow(scene, mapResource, hero))
    if (now.length !== this.forABlow.length || now.some((hero, i) => this.forABlow[i] !== hero)) this.stale = true
    this.forABlow = now
  }

  private players(scene: Scene): HintedPlayer[] {
    return hintedPlayers(scene, whoseEyes(scene, this.localPlayerId))
  }

  private lookForBusy(): void {
    let count = 0
    for (const thing of this.things?.entities ?? [])
      if (isBusy(thing) && this.busy[count++] !== thing) this.stale = true
    if (count !== this.busy.length) this.stale = true
    if (this.stale) this.busy = this.things?.entities.filter(isBusy) ?? []
  }

  private lookForSplashes(): void {
    const isThrown = (one: Entity) => one.get(FigureLayersComponent)?.move?.isThrown === true
    const now = [...(this.figures?.entities.filter(isThrown) ?? []), ...(this.splashes?.entities ?? [])]
    if (now.length !== this.stirring.length || now.some((one, i) => this.stirring[i] !== one)) this.stale = true
    this.stirring = now
  }

  /** Whether `hero` is right before water in a wall, and something falls in there. */
  private isBeforeSplash(scene: Scene, hero: Actor, ahead: TileCoord): boolean {
    const { mapResource: map } = this
    if (!map || this.stirring.length === 0) return false
    const reach = (THROW_TILES + 1) * map.mapData.tileWidth
    const isNear = this.stirring.some((one) => (one as Actor).pos.distance(hero.pos) <= reach)
    return isNear && openWaterAt(scene, map, ahead) === 'walled'
  }

  /** By the number of whoever it is for, from 0. */
  private promptsFor(
    players: readonly HintedPlayer[],
    wordOf: (player: HintedPlayer) => Said | null,
  ): readonly (Prompt | undefined)[] {
    const heroes = players.map(({ hero }) => hero)
    const dazed = this.figures?.entities.filter((one) => one.get(FigureLayersComponent).layers.stars) ?? []
    const prompts: (Prompt | undefined)[] = []
    const linesAt = new Map<Entity, PromptLine[]>()
    for (const player of players) {
      const found = wordOf(player)
      if (!found) continue
      const { thing, word, icon } = found
      const { number } = player
      if (number === undefined)
        return [
          {
            value: icon ? { icon, lines: [{ text: word, players: [] }] } : word,
            about: [thing, player.hero, ...dazed],
          },
        ]
      const lines = linesAt.get(thing)
      if (lines) addLine(lines, word, number)
      else {
        const first: PromptLine[] = [{ text: word, players: [number] }]
        linesAt.set(thing, first)
        prompts[number - 1] = { value: { lines: first, ...(icon && { icon }) }, about: [thing, ...heroes, ...dazed] }
      }
    }
    return prompts
  }

  private wordInReach(player: HintedPlayer): Said | null {
    const { hero } = player
    if (!this.scene || hero.has(MoveRouteComponent) || sitsOut(hero)) return null
    const at = hero.get(PlayerActorComponent)
    if (!at || at.lastTileX === null || at.lastTileY === null) return null
    const { facing, lastTileX: tileX, lastTileY: tileY } = at
    const ahead = adjacentTile(tileX, tileY, facing)
    const carries = hero.get(CarriesComponent)
    if (!carries && this.isBeforeSplash(this.scene, hero, ahead)) return null
    const stance = { tileX, tileY, facing }
    const all = this.things?.entities ?? []
    for (const thing of pressTargets(this.scene, this.mapResource, all, stance, carries?.thing)) {
      if (followsHero(thing) && !triggerAt(thing, ahead.tileX, ahead.tileY, 'action-button')) continue
      const word = this.phrase(actionWord(thing, this.languages, this.locale, this.mapIds), player)
      if (word) return { word, thing }
    }
    // Where there is no room for it the button does nothing, and says nothing.
    const does = carries?.canBeThrown ? ACTION_WORDS.throw : carries?.isInReach ? ACTION_WORDS.putDown : null
    const word = does && this.phrase(does, player)
    return carries && word ? { word, thing: carries.thing } : null
  }

  private wordOfOther(player: HintedPlayer): Said | null {
    const { hero } = player
    if (!this.scene || !this.readers.includes(hero) || this.forABlow.includes(hero)) return null
    const thing = readAhead(this.scene, this.mapResource, hero)
    const word = thing && this.phrase(ACTION_WORDS.lift, player, 'attack')
    if (!thing || !word) return null
    // The sword is on the button then, also on a screen one touches. Whoever has none has never seen it.
    return { word, thing, ...(hero.has(ArmedComponent) && { icon: 'attack' }) }
  }

  private phrase(
    word: LocalizedText | null,
    { isFirst, hand, part }: HintedPlayer,
    verb: TouchVerb = 'action',
  ): string | null {
    if (!word || !this.scene) return null
    const say = (text: LocalizedText): string => playedText(text, this.languages, this.locale)
    const { engine } = this.scene
    // With a finger in play the button on the screen carries the name of its key. The screen is the first player's.
    const hasKey = isFirst ? keyboardInUse(engine) && !touchInUse(engine) : hand === 'keys'
    if (hasKey) return `${say(KEYS_BY_PART[part][verb])}: ${say(word)}`
    // There are four of them, and the first one tried is not this one.
    return hand === 'pad' && verb === 'attack' ? `${say(PAD_BUTTON)}: ${say(word)}` : say(word)
  }
}

/** Whoever reads the same words shares the line. */
function addLine(lines: PromptLine[], text: string, number: number): void {
  const same = lines.findIndex((line) => line.text === text)
  if (same < 0) lines.push({ text, players: [number] })
  else lines[same] = { text, players: [...lines[same].players, number] }
}
