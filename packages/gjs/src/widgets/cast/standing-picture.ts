import type { CharacterAnimation } from '@pixelrpg/engine'
import { GdkSpritePaintable } from '../../sprite/objects/GdkSpritePaintable.ts'
import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { resolveAnimation } from './character-animation.ts'

/**
 * A figure of `spriteSet` as it stands and looks at you. A still picture: in a
 * list of thirty people nobody wants thirty of them to move. `own` are the
 * animations of an older character, whose sheet has none.
 */
export function standingPicture(
  spriteSet: GdkSpriteSetResource | null,
  own: readonly CharacterAnimation[] = [],
): GdkSpritePaintable | null {
  const animations = spriteSet?.data?.characterAnimations ?? own
  const frame = (resolveAnimation(animations, null, 'down', true) ?? animations[0])?.frames[0]
  const sprite = frame && spriteSet?.getSprite(frame.spriteId)
  if (!sprite?.sourceTexture) return null
  const { sourceTexture, x, y, width, height } = sprite
  return new GdkSpritePaintable(sourceTexture, x, y, width, height, {
    keepAspectRatio: true,
    mirrored: frame.mirrored ?? false,
  })
}
