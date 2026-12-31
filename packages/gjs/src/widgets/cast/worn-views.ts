import type Gdk from '@girs/gdk-4.0'
import { type Facing, wornFrame } from '@pixelrpg/engine'
import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { framePaintable } from './frame-paintable.ts'

/** The sides somebody draws; the fourth is the second in a mirror. */
export const DRAWN_SIDES = ['down', 'left', 'up'] as const satisfies readonly Facing[]

/**
 * What a figure or clothes for one show of somebody who stands and looks `facing`, chosen as the game
 * chooses it; `null` without such a picture. Lay clothes over the figure as a picture of their own: two
 * pictures in one snapshot lose their hard pixels where it is drawn larger.
 */
export function standingFrom(sheet: GdkSpriteSetResource | null, facing: Facing): Gdk.Paintable | null {
  const frame = wornFrame(sheet?.data?.characterAnimations ?? [], facing)
  return frame && framePaintable(sheet, { ...frame, duration: 0 })
}
