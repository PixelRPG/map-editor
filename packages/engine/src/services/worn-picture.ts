import { type Actor, Animation, type Graphic, type Sprite } from 'excalibur'
import type { FigureLayer, StepPicture } from '../components/figure-layers.component.ts'
import { FigureComponent } from '../components/figure.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { AnimationFrame, CharacterAnimation, Facing } from '../types/data/index.ts'
import { frameGraphic } from '../utils/character.ts'
import { drawnSide, hasSteps } from '../utils/drawn-side.ts'
import { roleFromState } from '../utils/player-input.ts'
import { standing } from './figure-points.ts'
import { inkOf } from './picture-ink.ts'
import { insideOf } from './placed-picture.ts'
import { withoutLowest } from './sunk-animation.ts'

/** Which picture of a sheet of clothes goes with one of the figure. */
export interface WornFrame extends Pick<AnimationFrame, 'spriteId' | 'mirrored'> {
  /** It was drawn for this very step. One that was not goes up and down with the head. */
  readonly isOfStep: boolean
}

/**
 * What of `clothes` is seen on somebody who looks `facing`, at picture `step` of standing or walking.
 * The roles count and not the cells, for a sheet from elsewhere has its cells in another order. A side
 * nobody drew is the other one in a mirror; without that either, nothing is seen from there.
 */
export function wornFrame(
  clothes: readonly CharacterAnimation[],
  facing: Facing,
  isWalking = false,
  step = 0,
): WornFrame | null {
  const drawn = drawnSide(clothes, facing, isWalking, roleFromState)
  if (!drawn) return null
  const { spriteId, mirrored } = drawn[step % drawn.length]
  return { spriteId, mirrored, isOfStep: hasSteps(drawn) }
}

/**
 * Gear with a sheet of its own on somebody who looks `facing`, drawn right over the figure. `null` for
 * a side the sheet has nothing for.
 */
export function wornLayer({ data, sprites }: SpriteSetResource, facing: Facing): FigureLayer | null {
  const clothes = data?.characterAnimations ?? []
  const pictureOf = (frame: WornFrame | null): Sprite | null => {
    const sprite = frame && sprites[frame.spriteId]
    return sprite ? frameGraphic(sprite, frame) : null
  }
  const picture = pictureOf(wornFrame(clothes, facing))
  if (!picture) return null
  // Every picture of a figure is one of its own, for this step and this depth in the water.
  const known = new WeakMap<Graphic, StepPicture | null>()
  const ofStep = (figure: Actor): StepPicture | null => {
    const current = insideOf(figure)
    if (!current) return null
    const isAnimated = current instanceof Animation
    const shown = isAnimated ? current.currentFrame?.graphic : current
    if (!shown) return null
    const seen = known.get(shown)
    if (seen !== undefined) return seen
    const isWalking =
      figure.get(PlayerActorComponent)?.currentRole.startsWith('walk-') ?? figure.get(FigureComponent)?.moving ?? false
    const frame = wornFrame(clothes, facing, isWalking, isAnimated ? current.currentFrameIndex : 0)
    const whole = pictureOf(frame)
    const made = whole && placed(whole, shown, standingPicture(figure, facing) ?? shown, frame?.isOfStep ?? false)
    // On the map in the editor everybody is a little smaller, to fit into the frame of their tile.
    if (made) made.picture.scale = current.scale.clone()
    known.set(shown, made)
    return made
  }
  return { picture, at: 'middle', x: 0, y: 0, ofStep }
}

/** `worn` as it is on the picture `shown` of a figure that stands like `stands`. */
function placed(worn: Graphic, shown: Graphic, stands: Graphic, isOfStep: boolean): StepPicture {
  const down = isOfStep ? 0 : Math.round(headOf(shown) - headOf(stands))
  // In water the lowest part of the figure is gone, and what is worn there with it.
  const sunkPx = heightOf(stands) - heightOf(shown)
  const cutPx = sunkPx > 0 ? Math.max(0, sunkPx + down) : 0
  if (cutPx === 0) return { picture: worn, y: down }
  return { picture: withoutLowest(worn, cutPx), y: down - cutPx / 2 }
}

const headOf = (picture: Graphic) => inkOf(picture).y * heightOf(picture)

const heightOf = ({ height, scale }: Graphic) => height / scale.y

function standingPicture(figure: Actor, facing: Facing): Graphic | undefined {
  const stands = standing(figure, facing)
  return stands instanceof Animation ? stands.frames[0]?.graphic : stands
}
