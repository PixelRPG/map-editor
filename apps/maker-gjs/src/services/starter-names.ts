import GLib from '@girs/glib-2.0'
import type { SpriteSetData } from '@pixelrpg/engine'

import { contentMark } from './content-mark.ts'
import { isCutAlike, withTagsOf } from './starter-names.model.ts'
import { paintsMaps, parseStarterPacks } from './starter-packs.ts'
import { TEMPLATES_ROOT } from './templates.ts'

/** What the search needs of a loaded set. */
export interface SearchedSet {
  readonly data: SpriteSetData
  readonly path: string
}

const known = new WeakMap<SpriteSetData, SpriteSetData>()
/** By descriptor: every word somebody writes makes new data, and the starter's stays the same. */
const starters = new Map<string, SpriteSetData | null>()

/**
 * A set as the search reads it. A game keeps its own copy of the starter's
 * sheet, and one made before the pictures had names has none. Where its
 * picture still is the starter's, byte for byte, the names are the starter's
 * too, but for the tiles somebody gave words of their own. They are only read
 * here; `SheetEdits.keepBorrowed` writes them into the game before its picture
 * becomes another one.
 */
export function searchedPictures({ data, path }: SearchedSet): SpriteSetData {
  let named = known.get(data)
  if (!named) {
    named = withStarterTags(data, path)
    known.set(data, named)
  }
  return named
}

/**
 * The picture the starter came with at first, by its `contentMark`. One tile
 * looks different in it, and none that `carries`. When the starter gets a new
 * picture, the mark of the one before belongs here.
 */
const EARLIER_PICTURES = new Set(['808c8d734480bc94'])

const copied = new WeakMap<SpriteSetData, SpriteSetData | null>()

/** The starter's sheet a set is a copy of, for certain: with the very picture the app came with, now or earlier. */
export function starterOf({ data, path }: SearchedSet): SpriteSetData | null {
  let starter = copied.get(data)
  if (starter === undefined) {
    starter = findStarter(data, path, EARLIER_PICTURES)
    copied.set(data, starter)
  }
  return starter
}

function findStarter(data: SpriteSetData, path: string, earlier: ReadonlySet<string>): SpriteSetData | null {
  for (const descriptorPath of tilesetPaths()) {
    const starter = readSet(descriptorPath)
    if (!starter || !isCutAlike(data, starter)) continue
    const picture = read(pictureOf(data, path))
    if (!picture) return null
    if (earlier.has(contentMark(picture.toArray()))) return starter
    if (read(pictureOf(starter, descriptorPath))?.equal(picture)) return starter
  }
  return null
}

function withStarterTags(data: SpriteSetData, path: string): SpriteSetData {
  if (data.pieces && data.sprites.every(({ tags }) => tags)) return data
  const starter = findStarter(data, path, new Set())
  return starter ? withTagsOf(data, starter) : data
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

let paths: readonly string[] | undefined

/** Not from the catalogue of the shelf: that one loads pictures, and a project is also open where there is no display. */
function tilesetPaths(): readonly string[] {
  paths ??= parseStarterPacks(readJson(`${TEMPLATES_ROOT}/starter-packs.json`))
    .filter(paintsMaps)
    .map(({ spriteSet }) => `${TEMPLATES_ROOT}/${spriteSet}`)
  return paths
}

function readJson(path: string): unknown {
  const bytes = read(path)?.toArray()
  return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null
}

function readSet(path: string): SpriteSetData | null {
  let set = starters.get(path)
  if (set === undefined) {
    set = readJson(path) as SpriteSetData | null
    starters.set(path, set)
  }
  return set
}
