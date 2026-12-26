import { type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { MovementComponent } from '../components/movement.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { playingHand } from '../services/keyboard-seen.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import { playerOptions } from '../services/player-options.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { WALK_HINT_SLOT } from '../services/walk-hint.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

const WORDS = {
  keys: MENU_WORDS.walkByKeys,
  mouse: MENU_WORDS.walkByKeys,
  pad: MENU_WORDS.walkByPad,
  finger: MENU_WORDS.walkByFinger,
}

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

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** A hero who can walk. */
  private walkers: Query<typeof PlayerComponent | typeof MovementComponent> | null = null
  private steps = 0

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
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
    this.walkers = world.queryManager.createQuery([PlayerComponent, MovementComponent])
    this.subscriptions.add(
      this.events.on(EngineEvent.WALKED_ONTO_TILE, () => {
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
    if (this.isWanted(this.scene))
      setHudSlot(this.scene, WALK_HINT_SLOT, { text: this.line(this.scene) }, [...(this.walkers?.entities ?? [])])
    else setHudSlot(this.scene, WALK_HINT_SLOT, null)
  }

  private isWanted(scene: Scene): boolean {
    if (!isRuntimeModeActive(scene) || this.isKnown(scene) || isPlayerBusy(scene)) return false
    return Boolean(this.walkers?.entities.length)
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
    return resolveText(WORDS[playingHand(scene.engine)], this.locale ?? fallback, fallback)
  }
}
