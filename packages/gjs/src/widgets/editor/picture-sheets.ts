import type { SpriteSetResource } from '@pixelrpg/engine'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'

const loaded = new WeakMap<SpriteSetResource, { of: unknown; sheet: Promise<GdkSpriteSetResource | null> }>()

/**
 * The GTK side of a loaded sprite set, built once per set: every picture row
 * and picker dialog asks again, and a sheet's texture is not free. Anew when
 * somebody drew on its picture or put one more on it.
 */
export function loadPictureSheet(set: SpriteSetResource | undefined): Promise<GdkSpriteSetResource | null> {
  if (!set) return Promise.resolve(null)
  // The set stays the same object when its file is read again; what is cut out of it does not.
  const of = set.sprites
  const known = loaded.get(set)
  if (known?.of === of) return known.sheet
  const sheet = GdkSpriteSetResource.fromEngineResource(set).catch((error: unknown) => {
    console.warn('[picture-sheets] could not load a sprite set:', error)
    return null
  })
  loaded.set(set, { of, sheet })
  return sheet
}
