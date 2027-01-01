import { type ExcaliburGraphicsContext, Sprite, type SpriteOptions } from 'excalibur'
import type { AnimationFrame, PictureMovement } from '../types/data/index.ts'
import { type PictureClock, pictureClockOf } from './picture-clock.ts'
import { type Cell, type PictureSteps, pictureSteps, pictureStepAt, untilNextStep } from './picture-steps.ts'

/** One step: how far from the picture itself it is on the sheet. */
interface ShownStep {
  readonly x: number
  readonly y: number
  readonly isMirrored: boolean
}

interface Movement {
  readonly shown: readonly ShownStep[]
  readonly steps: PictureSteps
}

/**
 * A picture of a sheet that moves by itself ({@link PictureMovement}). For whoever looks into it, it is
 * the picture that stands still; only what is drawn goes by the {@link PictureClock} of the screen. So one
 * object does for all cells of a map: where it is drawn says which step it is at.
 */
export class MovingSprite extends Sprite {
  /** The cell it belongs to, for one that is not drawn as part of the ground. */
  cell: Cell | null = null
  private step: ShownStep | null = null

  constructor(
    options: SpriteOptions,
    private readonly movement: Movement,
  ) {
    super(options)
  }

  override clone(): MovingSprite {
    const { image, sourceView, destSize } = this
    const copy = new MovingSprite(
      { image, sourceView: { ...sourceView }, destSize: { ...destSize }, ...this.cloneGraphicOptions() },
      this.movement,
    )
    copy.cell = this.cell
    return copy
  }

  override draw(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { ms, isStill } = pictureClockOf(ctx)
    const { shown, steps } = this.movement
    const cell = this.cell ?? { x: Math.floor(x / this.width), y: Math.floor(y / this.height) }
    this.step = isStill ? null : shown[pictureStepAt(steps, ms, cell)]
    super.draw(ctx, x, y)
  }

  override _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { sourceView, destSize, image } = this
    const step = this.step
    if (!step || !image.isLoaded) {
      super._drawImage(ctx, x, y)
      return
    }
    if (step.isMirrored) {
      ctx.translate(2 * x + destSize.width, 0)
      ctx.scale(-1, 1)
    }
    const { width, height } = sourceView
    const [left, top] = [sourceView.x + step.x, sourceView.y + step.y]
    ctx.drawImage(image.image, left, top, width, height, x, y, destSize.width, destSize.height)
  }

  /** Milliseconds until it, or the same picture in another cell, shows something else. */
  untilNextStep({ ms, isStill }: PictureClock): number {
    return isStill ? Number.POSITIVE_INFINITY : untilNextStep(this.movement.steps, ms)
  }
}

/** `still` as it moves, or `null` where none of its steps is on the sheet. */
export function movingSprite(
  still: Sprite,
  { frames, neighbours }: PictureMovement,
  spriteOf: (id: number) => Sprite | undefined,
  inPiece?: Cell,
): MovingSprite | null {
  const { image, sourceView, destSize } = still
  const there = frames.flatMap((frame: AnimationFrame) => {
    const sprite = spriteOf(frame.spriteId)
    return sprite?.image === image ? [{ frame, sprite }] : []
  })
  if (there.length === 0) return null
  const shown = there.map(({ frame, sprite }) => ({
    x: sprite.sourceView.x - sourceView.x,
    y: sprite.sourceView.y - sourceView.y,
    isMirrored: frame.mirrored === true,
  }))
  const steps = pictureSteps(
    there.map(({ frame }) => frame),
    neighbours,
    inPiece,
  )
  return new MovingSprite({ image, sourceView: { ...sourceView }, destSize: { ...destSize } }, { shown, steps })
}
