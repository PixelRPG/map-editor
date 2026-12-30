import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { heroOf, sitsOut } from '../services/heroes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { playingHand } from '../services/keyboard-seen.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import { playerOptions } from '../services/player-options.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { namedPart } from '../services/seats.ts'
import { WALK_HINT_SLOT } from '../services/walk-hint.ts'
import { whoPlaysHere } from '../services/whose-eyes.ts'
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

/** One tile can be an accident; after so many the hero goes where the player wants. */
const FIRST_STEPS = 2

/**
 * Says how one walks, until the hero has taken the first steps. `PlayerOptions`
 * keeps that the person at this device knows it, so no other game says it
 * again. Fingers and keys are learned one by one: with a finger the stick
 * waits on the screen meanwhile (`TouchControlSystem`), which otherwise is
 * nowhere to be seen before it is used.
 */
export class WalkHintSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private steps = 0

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
        if (playerId !== whoPlaysHere(scene, this.localPlayerId)) return
        // In a scene somebody else leads the hero.
        if (this.isKnown(scene) || isPlayerBusy(scene) || ++this.steps < FIRST_STEPS) return
        playerOptions(scene.engine).set({ [this.knownAs(scene)]: true })
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, () => {
        this.steps = 0
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, WALK_HINT_SLOT, null)
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    if (!this.scene) return
    // It speaks of the hero, so it keeps off them: this is the first picture of a game.
    const hero = this.isWanted(this.scene) ? heroOf(this.scene, whoPlaysHere(this.scene, this.localPlayerId)) : null
    if (hero?.has(MovementComponent) && !sitsOut(hero)) {
      setHudSlot(this.scene, WALK_HINT_SLOT, { text: this.line(this.scene) }, [hero])
    } else setHudSlot(this.scene, WALK_HINT_SLOT, null)
  }

  private isWanted(scene: Scene): boolean {
    return isRuntimeModeActive(scene) && !this.isKnown(scene) && !isPlayerBusy(scene)
  }

  private isKnown(scene: Scene): boolean {
    return playerOptions(scene.engine)[this.knownAs(scene)]
  }

  /** Whoever walks with one of keys and gamepad is not told of the other: there the hand is on it already. */
  private knownAs(scene: Scene): 'walksByFinger' | 'walksByKeys' {
    return playingHand(scene.engine) === 'finger' ? 'walksByFinger' : 'walksByKeys'
  }

  private line(scene: Scene): string {
    const fallback = effectiveLanguages(this.languages).default
    const hand = playingHand(scene.engine)
    const words = hand === 'keys' || hand === 'mouse' ? BY_KEYS[namedPart(scene.engine)] : WORDS[hand]
    return resolveText(words, this.locale ?? fallback, fallback)
  }
}
