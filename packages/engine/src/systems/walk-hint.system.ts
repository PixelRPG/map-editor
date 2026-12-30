import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { sitsOut } from '../services/heroes.ts'
import { type HintedPlayer, hintedPlayers, learnedIn, whomToTell } from '../services/hinted-players.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { MovementComponent } from '../components/movement.component.ts'
import type { HudLine } from '../components/hud-state.component.ts'
import { LearnedComponent } from '../components/learned.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import { playerOptions } from '../services/player-options.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { seatsOf } from '../services/seats.ts'
import { WALK_HINT_SLOT } from '../services/walk-hint.ts'
import { whoPlaysHere } from '../services/whose-eyes.ts'
import type { Seat } from '../utils/seats.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

const WORDS = {
  pad: MENU_WORDS.walkByPad,
  finger: MENU_WORDS.walkByFinger,
}

/** With the arrow keys, but for the half that has none. */
const BY_KEYS = { whole: MENU_WORDS.walkByKeys, left: MENU_WORDS.walkByLeftKeys, right: MENU_WORDS.walkByKeys }

/** The same for whoever plays beside the first player: a click leads that one's hero. */
const BY_KEYS_ALONE = {
  whole: MENU_WORDS.walkByArrowKeys,
  left: MENU_WORDS.walkByLettersOnly,
  right: MENU_WORDS.walkByArrowKeys,
}

/** One tile can be an accident; after so many the hero goes where the player wants. */
const FIRST_STEPS = 2

/**
 * Says how one walks, until the hero has taken the first steps. `PlayerOptions`
 * keeps that the person at this device knows it, so no other game says it
 * again. Fingers and keys are learned one by one: with a finger the stick
 * waits on the screen meanwhile (`TouchControlSystem`), which otherwise is
 * nowhere to be seen before it is used.
 *
 * Whoever comes to play beside them is told in every run, by their number: nobody
 * knows whether it is the same person as last time.
 */
export class WalkHintSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** So many tiles by player, on this map. */
  private readonly steps = new Map<string, number>()
  /** Who is being told, where several play: the line stays with them. */
  private told: string | null = null
  private seats: readonly Seat[] = []

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  /** Switch the language of the line; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.WALKED_ONTO_TILE, ({ playerId }) => {
        const player = this.players(scene).find((one) => one.playerId === playerId)
        // In a scene somebody else leads the hero.
        if (!player || isPlayerBusy(scene)) return
        const steps = (this.steps.get(playerId) ?? 0) + 1
        this.steps.set(playerId, steps)
        if (steps < FIRST_STEPS) return
        learnedIn(scene).walked.add(playerId)
        // Whoever plays beside them says nothing about the person this device belongs to.
        if (player.isFirst && !this.isKnown(scene, player)) playerOptions(scene.engine).set({ [knownAs(player)]: true })
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        this.steps.clear()
        if (!mode) SessionState.unset(scene, LearnedComponent)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, WALK_HINT_SLOT, null)
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const { scene } = this
    if (!scene) return
    if (isRuntimeModeActive(scene)) this.forgetWhoLeft(scene)
    const player = this.whomToTell(scene)
    this.told = player?.number === undefined ? null : player.playerId
    // It speaks of the hero, so it keeps off them: this is the first picture of a game.
    if (player) setHudSlot(scene, WALK_HINT_SLOT, this.line(player), [player.hero])
    else setHudSlot(scene, WALK_HINT_SLOT, null)
  }

  private whomToTell(scene: Scene): HintedPlayer | null {
    if (!isRuntimeModeActive(scene) || isPlayerBusy(scene)) return null
    const wanting = this.players(scene).filter(
      (player) => !this.isKnown(scene, player) && player.hero.has(MovementComponent) && !sitsOut(player.hero),
    )
    return whomToTell(wanting, this.told)
  }

  private players(scene: Scene): HintedPlayer[] {
    return hintedPlayers(scene, whoPlaysHere(scene, this.localPlayerId))
  }

  /** The next one with that number may be somebody else. */
  private forgetWhoLeft(scene: Scene): void {
    const now = seatsOf(scene.engine)
    if (now === this.seats) return
    const { walked, swung } = learnedIn(scene)
    for (const { playerId } of this.seats.slice(1)) {
      if (now.some((seat) => seat.playerId === playerId)) continue
      for (const known of [walked, swung, this.steps]) known.delete(playerId)
    }
    this.seats = now
  }

  private isKnown(scene: Scene, player: HintedPlayer): boolean {
    return player.isFirst ? playerOptions(scene.engine)[knownAs(player)] : learnedIn(scene).walked.has(player.playerId)
  }

  private line({ hand, part, isFirst, number }: HintedPlayer): HudLine {
    const fallback = effectiveLanguages(this.languages).default
    const byKeys = isFirst ? BY_KEYS : BY_KEYS_ALONE
    const words = hand === 'keys' || hand === 'mouse' ? byKeys[part] : WORDS[hand]
    const text = resolveText(words, this.locale ?? fallback, fallback)
    return number === undefined ? { text } : { text, players: [number] }
  }
}

/** Whoever walks with one of keys and gamepad is not told of the other: there the hand is on it already. */
function knownAs({ hand }: HintedPlayer): 'walksByFinger' | 'walksByKeys' {
  return hand === 'finger' ? 'walksByFinger' : 'walksByKeys'
}
