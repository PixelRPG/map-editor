import { type Scene, System, SystemType, type World } from 'excalibur'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { isConfirmed, isRead } from '../services/dialogue-state.ts'
import { areHandsTaken } from '../services/menu-state.ts'
import { stillBusy } from '../services/still-busy-words.ts'
import { isTurnHere, nameOfTurn, turnNumber } from '../services/whose-turn.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { SessionState } from '../utils/session-state.ts'

/** So long the line stays after a press. */
export const STILL_BUSY_MS = 2500

/**
 * Says whom everybody waits for when somebody presses or taps and it is not up to
 * them how a text or a question goes on. Whoever reads at a device of their
 * own turns the pages by themselves, so they are told only at the end of the last.
 *
 * Before `DialogueSystem`, which takes the press and draws the words beside the box.
 */
export class StillBusySystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private scene: Scene | null = null
  private leftMs = 0
  /** The text the line is about. */
  private about: DialogueStateComponent | null = null
  private wasPressed = false

  constructor(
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
  }

  public dispose(): void {
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    if (!scene) return
    const open = SessionState.get(scene, DialogueStateComponent)
    const isAsked = this.isAsked(scene, open)
    if (open !== this.about) this.leftMs = 0
    this.about = open
    this.leftMs = isAsked ? STILL_BUSY_MS : this.leftMs - elapsedMs
    if (!open) return
    const number = this.leftMs > 0 && !open.isOwn && !areHandsTaken(scene) ? turnNumber(scene) : undefined
    if (number === undefined) this.leftMs = 0
    open.waitsFor = number === undefined ? null : this.wordsOf(scene, open, number)
  }

  private wordsOf(scene: Scene, { hold }: DialogueStateComponent, number: number): string {
    const { default: fallback } = effectiveLanguages(this.languages)
    const words = stillBusy(hold ? 'chooses' : 'reads', number, nameOfTurn(scene))
    return resolveText(words, this.locale ?? fallback, fallback)
  }

  /** Whether somebody here wants it to go on just now, and has no say in it. */
  private isAsked(scene: Scene, open: DialogueStateComponent | null): boolean {
    const input = SessionState.get(scene, MenuIntentComponent)
    const isPressed = input?.othersConfirm ?? false
    const isNew = isPressed && !this.wasPressed
    this.wasPressed = isPressed
    if (!open) return false
    return isNew || (!isTurnHere(scene) && isRead(open) && isConfirmed(open, input?.confirmHeld ?? false))
  }
}
