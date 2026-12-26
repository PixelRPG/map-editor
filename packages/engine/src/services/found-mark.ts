import { Actor, Color, type ExcaliburGraphicsContext, Graphic, vec } from 'excalibur'

import { zFor } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { isRuntimeModeActive } from './runtime-mode.ts'
import { findPlacementActor } from './selection-highlight.ts'

/** The frame that says "here it is" around a thing somebody was led to. Clearer than the one of a selection, and soon gone. */

const NAME = 'found-mark'
const LINE = Color.fromHex('#f5c211')
const RIM = Color.fromHex('#241f31')
/** All in pixels of the screen, so that it is as clear on a map one sees whole. */
const THICK_PX = 4
const RIM_PX = 1.5
const AWAY_PX = 5
const LEAST_PX = 28
const PULSE_MS = 700
const PULSES = 4
const FAINTEST = 0.35

export const FOUND_MARK_MS = PULSE_MS * PULSES

/** How strong the frame is after `elapsed`; `null` once it is over. `isStill` for whoever asked for less motion. */
export function foundMarkStrength(elapsed: number, isStill: boolean): number | null {
  if (elapsed >= FOUND_MARK_MS) return null
  if (isStill) return 1
  const wave = (1 + Math.cos((elapsed / PULSE_MS) * 2 * Math.PI)) / 2
  return FAINTEST + (1 - FAINTEST) * wave
}

class FoundFrame extends Graphic {
  constructor(
    private readonly scene: MapScene,
    private readonly size: { width: number; height: number },
  ) {
    super({ width: size.width, height: size.height })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext): void {
    const px = 1 / this.scene.camera.zoom
    const [w, h] = [this.size.width, this.size.height].map((side) => Math.max(side + 2 * AWAY_PX * px, LEAST_PX * px))
    // The dark one shows on both sides of the yellow: one of them is clear on any ground.
    this._frame(ctx, w - 2 * RIM_PX * px, h - 2 * RIM_PX * px, (THICK_PX + 2 * RIM_PX) * px, RIM)
    this._frame(ctx, w, h, THICK_PX * px, LINE)
  }

  /** Four bars around `w` × `h`: a rectangle of the context is filled. */
  private _frame(ctx: ExcaliburGraphicsContext, w: number, h: number, thick: number, colour: Color): void {
    const [left, top] = [(this.size.width - w) / 2, (this.size.height - h) / 2]
    for (const [x, y, width, height] of [
      [left - thick, top - thick, w + 2 * thick, thick],
      [left - thick, top + h, w + 2 * thick, thick],
      [left - thick, top, thick, h],
      [left + w, top, thick, h],
    ]) {
      ctx.drawRectangle(vec(x, y), width, height, colour)
    }
  }

  clone(): FoundFrame {
    return new FoundFrame(this.scene, this.size)
  }
}

/** Mark the thing `placementId` for a moment. `false` when it is not on the map. */
export function markFound(scene: MapScene, placementId: string, isStill: boolean): boolean {
  for (const old of scene.actors.filter(({ name }) => name === NAME)) old.kill()
  const thing = findPlacementActor(scene, placementId)
  if (!thing) return false
  const { width, height } = thing
  const mark = new Actor({ name: NAME, pos: thing.pos.clone(), anchor: thing.anchor.clone(), width, height })
  mark.z = zFor('overlay') + 26
  mark.graphics.forceOnScreen = true
  mark.graphics.use(new FoundFrame(scene, { width, height }))
  // By the clock: a frame that stands still lets the editor rest, and Excalibur counts a rest as next to nothing.
  const since = performance.now()
  mark.onPostUpdate = () => {
    const strength = isRuntimeModeActive(scene) ? null : foundMarkStrength(performance.now() - since, isStill)
    if (strength === null) mark.kill()
    else {
      mark.pos = thing.pos
      mark.graphics.opacity = strength
    }
  }
  scene.add(mark)
  return true
}
