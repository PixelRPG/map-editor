import GLib from '@girs/glib-2.0'
import type { SpriteSetData } from '@pixelrpg/engine'
import type { GdkSpriteSetResource } from '@pixelrpg/gjs'

import { loadTilesetPacks } from './starter-pack-catalog.ts'
import { isCutAlike, withTagsOf } from './starter-names.model.ts'

const known = new WeakMap<SpriteSetData, SpriteSetData>()

/**
 * A set as the search reads it. A game keeps its own copy of the starter's
 * sheet, and one made before the pictures had names has none. Where its
 * picture still is the starter's, byte for byte, the names are the starter's
 * too. They are only read: nothing in the game changes.
 */
export function searchedPictures({ data, path }: GdkSpriteSetResource): SpriteSetData {
  let named = known.get(data)
  if (!named) {
    named = withStarterTags(data, path)
    known.set(data, named)
  }
  return named
}

function withStarterTags(data: SpriteSetData, path: string): SpriteSetData {
  if (data.sprites.some(({ tags }) => tags?.length)) return data
  const picture = read(pictureOf(data, path))
  if (!picture) return data
  for (const { descriptorPath } of loadTilesetPacks()) {
    const starter = readSet(descriptorPath)
    if (!starter || !isCutAlike(data, starter)) continue
    if (read(pictureOf(starter, descriptorPath))?.equal(picture)) return withTagsOf(data, starter)
  }
  return data
}

function pictureOf(data: SpriteSetData, path: string): string | null {
  return data.image ? GLib.build_filenamev([GLib.path_get_dirname(path), data.image.path]) : null
}

function read(path: string | null): GLib.Bytes | null {
  try {
    const [ok, bytes] = path ? GLib.file_get_contents(path) : [false, null]
    return ok && bytes ? new GLib.Bytes(bytes) : null
  } catch {
    return null
  }
}

function readSet(path: string): SpriteSetData | null {
  const bytes = read(path)?.toArray()
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as SpriteSetData) : null
}
