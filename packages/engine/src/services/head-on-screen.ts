import { type Actor, type Scene, vec } from 'excalibur'
import { topOf } from './figure-layers.ts'
import { reachOf } from './hero-mark.ts'
import { inkOf } from './picture-ink.ts'
import type { UiRect } from './ui-anchor.ts'

/** Where somebody is on the screen, in device pixels: for what is drawn over a head. */
export interface HeadOnScreen {
  /** The middle of the figure. */
  readonly x: number
  /** The highest thing on it, with a hat and what it carries (`topOf`), and its lowest sole. */
  readonly top: number
  readonly bottom: number
  /** The upper half of what is drawn: a figure is about as high as two heads. */
  readonly face: UiRect
}

export function headOnScreen(scene: Scene, actor: Actor, ratio: number): HeadOnScreen {
  const { left, top: over, width, height } = actor.graphics.bounds
  const { current } = actor.graphics
  const reach = current ? reachOf(current) : { top: 0, bottom: 1 }
  const ink = current ? inkOf(current) : { x: 0, width: 1 }
  const onScreen = (x: number, y: number) => {
    const at = scene.engine.screen.worldToScreenCoordinates(vec(x, y))
    return { x: Math.round(at.x * ratio), y: Math.round(at.y * ratio) }
  }
  const [head, feet] = [reach.top, reach.bottom].map((share) => onScreen(left + width / 2, over + share * height))
  const { y: top } = onScreen(left, topOf(actor))
  const [from, to] = [ink.x, ink.x + ink.width].map((share) => onScreen(left + share * width, over).x)
  const face = { x: from, y: head.y, width: to - from, height: Math.round((feet.y - head.y) / 2) }
  return { x: head.x, top, bottom: feet.y, face }
}

/** All of the figure, with its hat and what it carries. */
export function figureOf({ face, top, bottom }: HeadOnScreen): UiRect {
  return { x: face.x, y: top, width: face.width, height: bottom - top }
}
