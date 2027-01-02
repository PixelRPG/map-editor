import type { Scene } from 'excalibur'
import { AskStateComponent } from '../components/ask-state.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { heroOf } from '../services/heroes.ts'
import { SessionState } from '../utils/session-state.ts'
import { OLD_PRESS_MS } from './hands-in.ts'

/**
 * The button of a guest from the door until the map behind it is there. The picture of
 * before stays, and the last press is kept: a child presses as soon as the door
 * opens, and not once the map has come. A blow is none a moment later.
 */
export class PressMeanwhile {
  private wasHeld = true
  private pressedAt = Number.NEGATIVE_INFINITY

  constructor(
    private readonly before: Scene,
    private readonly playerId: string,
    private readonly now: () => number,
  ) {}

  /** Whether they pressed so short a time ago that it still counts. One that opens a menu is gone before anybody looks. */
  get isFresh(): boolean {
    return this.now() - this.pressedAt <= OLD_PRESS_MS
  }

  /** Look in every frame. The page "One moment" stops the hero and not this: it hears no key itself at first. */
  look(): void {
    const before = this.before
    const isHeld = heroOf(before, this.playerId)?.get(InputSourceComponent)?.actionDown ?? false
    // What turns a page or picks an answer in the old picture asks nothing of the hero.
    const isReading = SessionState.get(before, DialogueStateComponent) ?? SessionState.get(before, AskStateComponent)
    if (isHeld && !this.wasHeld && !isReading) this.pressedAt = this.now()
    this.wasHeld = isHeld
  }
}
