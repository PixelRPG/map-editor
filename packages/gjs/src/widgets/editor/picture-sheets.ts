import type { SpriteSetResource } from '@pixelrpg/engine'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'

const loaded = new WeakMap<SpriteSetResource, Promise<GdkSpriteSetResource | null>>()

/**
 * The GTK side of a loaded sprite set, built once per set: every picture row
 * and picker dialog asks again, and a sheet's texture is not free.
 */
export function loadPictureSheet(set: SpriteSetResource | undefined): Promise<GdkSpriteSetResource | null> {
  if (!set) return Promise.resolve(null)
  let sheet = loaded.get(set)
  if (!sheet) {
    sheet = GdkSpriteSetResource.fromEngineResource(set).catch((error: unknown) => {
      console.warn('[picture-sheets] could not load a sprite set:', error)
      return null
    })
    loaded.set(set, sheet)
  }
  return sheet
}
