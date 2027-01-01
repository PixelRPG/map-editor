import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type { Picture } from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import { pixelsOf } from '@pixelrpg/gjs/drawing-picture'

import { cellName, isCutAlike, type StarterCells, starterCells, withTagsOf } from './starter-names.model.ts'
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

/** One picture as the search reads it; `undefined` when the game has no such picture. */
export function searchedPicture(
  game: { readonly spriteSets: ReadonlyMap<string, SearchedSet> } | null | undefined,
  { spriteSetId, spriteId }: { readonly spriteSetId: string; readonly spriteId: number },
) {
  const set = game?.spriteSets.get(spriteSetId)
  return set && searchedPictures(set).sprites.find(({ id }) => id === spriteId)
}

const copied = new WeakMap<SpriteSetData, StarterCopy | null>()

interface StarterCopy {
  readonly starter: SpriteSetData
  readonly cells: StarterCells
}

/**
 * The starter's sheet a set is a copy of, for certain, with those of its
 * pictures that look here as they came: somebody may have drawn on some of
 * them, or the starter has got a better one since.
 */
export function starterOf(set: SearchedSet): SpriteSetData | null {
  const copy = copyOf(set)
  if (!copy) return null
  const { starter, cells } = copy
  return { ...starter, sprites: starter.sprites.filter((sprite) => cells.same.has(cellName(sprite))) }
}

/**
 * A game's own copy of the starter's sheet called `id`, for what is made of its
 * tiles; `null` when the set is another one. What somebody drew on a tile is in
 * it, as it is on every map; a tile they wiped is gone from it. A copy from before
 * the sheet had buildings borrows them, also once it was drawn on: `keepBorrowed` has no need to write them.
 */
export function ownCopyOf(id: string, set: SearchedSet): SpriteSetData | null {
  const copy = copyOf(set)
  if (copy?.starter.id !== id) return null
  const { data } = set
  const { buildings = copy.starter.buildings } = data
  return {
    ...data,
    ...(buildings && { buildings }),
    sprites: data.sprites.filter((sprite) => !copy.cells.wiped.has(cellName(sprite))),
  }
}

/** A stroke gives a set new data, so what is known of the old one is never asked again. */
function copyOf({ data, path }: SearchedSet): StarterCopy | null {
  let copy = copied.get(data)
  if (copy === undefined) {
    copy = findCopy(data, path)
    copied.set(data, copy)
  }
  return copy
}

function findCopy(data: SpriteSetData, path: string): StarterCopy | null {
  let picture: Picture | null | undefined
  for (const descriptorPath of tilesetPaths()) {
    const starter = readSet(descriptorPath)
    if (!starter || !isCutAlike({ ...data, rows: starter.rows }, starter)) continue
    picture ??= pixels(read(pictureOf(data, path)))
    const first = pixelsOfStarter(starter, descriptorPath)
    const cells = picture && first && starterCells({ data, picture }, { data: starter, picture: first })
    if (cells) return { starter, cells }
  }
  return null
}

const starterPixels = new Map<string, Picture | null>()

function pixelsOfStarter(starter: SpriteSetData, path: string): Picture | null {
  let picture = starterPixels.get(path)
  if (picture === undefined) {
    picture = pixels(read(pictureOf(starter, path)))
    starterPixels.set(path, picture)
  }
  return picture
}

function pixels(file: GLib.Bytes | null): Picture | null {
  try {
    return file && pixelsOf(Gdk.Texture.new_from_bytes(file))
  } catch (error) {
    console.warn('[starter-names] a picture cannot be read:', error)
    return null
  }
}

function findStarter(data: SpriteSetData, path: string): SpriteSetData | null {
  for (const descriptorPath of tilesetPaths()) {
    const starter = readSet(descriptorPath)
    if (!starter || !isCutAlike(data, starter)) continue
    const picture = read(pictureOf(data, path))
    if (!picture) return null
    if (read(pictureOf(starter, descriptorPath))?.equal(picture)) return starter
  }
  return null
}

function withStarterTags(data: SpriteSetData, path: string): SpriteSetData {
  if (data.pieces && data.sprites.every(({ tags }) => tags)) return data
  const starter = findStarter(data, path)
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
