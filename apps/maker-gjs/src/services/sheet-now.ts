import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { GdkSpriteSetResource } from '@pixelrpg/gjs'

import type { ProjectStore } from './project-store.ts'

/**
 * A sheet of the game with its pictures as they are now, for whoever copies one, begins with one or asks once
 * what is on it. Read from the file: the sheet in memory (`loadPictureSheet`) follows a stroke only a moment
 * later, and is for what is drawn again when it has.
 */
export function sheetNow(
  { pictures, resource }: Pick<ProjectStore, 'pictures' | 'resource'>,
  id: string,
): GdkSpriteSetResource | null {
  const now = pictures.readSheet(id)
  if (!now) return null
  try {
    const texture = Gdk.Texture.new_from_bytes(new GLib.Bytes(now.image))
    return GdkSpriteSetResource.fromTexture(now.data, texture, resource?.spriteSets.get(id)?.path)
  } catch (error) {
    console.warn('[sheetNow] a picture cannot be read:', id, error)
    return null
  }
}
