import type Gdk from '@girs/gdk-4.0'
import type { AnimationFrame } from '@pixelrpg/engine'

import type { GdkSpriteSetResource } from '../../sprite/index.ts'

/** What a frame of an animation looks like, turned round where it says so. */
export function framePaintable(
  spriteSet: GdkSpriteSetResource | null | undefined,
  { spriteId, mirrored }: AnimationFrame,
): Gdk.Paintable | null {
  return spriteSet?.getSprite(spriteId)?.createPaintable({ keepAspectRatio: true, mirrored }) ?? null
}
