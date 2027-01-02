import type Gtk from '@girs/gtk-4.0'

import { signalsOf } from '../../utils/discard.ts'
import { GdkSpritePaintable } from '../objects/GdkSpritePaintable.ts'
import type { PictureInSteps } from './picture-in-steps.ts'
import { whileSeen } from './while-seen.ts'

/** What shows one picture. */
type ShowsPicture = Gtk.Picture | Gtk.Image

/** Let `widget` show a picture that moves in the game moving, too, whichever one it is given. Call it once. */
export function letMove(widget: ShowsPicture): void {
  const moving = new MovingPicture(widget)
  const signals = signalsOf(widget)
  signals.connect(widget, 'map', () => moving.begin())
  signals.connect(widget, 'unmap', () => moving.end())
  signals.connect(widget, 'notify::paintable', () => moving.takePicture())
  signals.onEnd(() => moving.end())
  moving.takePicture()
}

class MovingPicture {
  /** A paintable of its own: the one it was given is shown elsewhere as well, where perhaps nobody looks. */
  private own: GdkSpritePaintable | null = null
  private steps: PictureInSteps | null = null
  private readonly seen: ReturnType<typeof whileSeen>

  constructor(private readonly widget: ShowsPicture) {
    this.seen = whileSeen(widget, this)
  }

  takePicture(): void {
    const given = this.widget.paintable
    if (given === this.own && given) return
    this.end()
    this.own = given instanceof GdkSpritePaintable && given.sprite?.moves ? given.copy() : null
    this.steps = null
    if (!this.own) return
    this.widget.paintable = this.own
    if (this.widget.get_mapped()) this.begin()
  }

  begin(): void {
    if (this.own) this.seen.begin()
  }

  end(): void {
    this.seen.end()
  }

  show(ms: number): number {
    this.steps ??= this.own?.sprite?.moves?.() ?? null
    if (!this.steps) return Number.POSITIVE_INFINITY
    this.own?.showStep(this.steps.at(ms))
    return this.steps.untilNext(ms)
  }

  rest(): void {
    this.own?.showStill()
  }
}
