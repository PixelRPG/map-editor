import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type { SpriteSetData } from '@pixelrpg/engine'

import { GdkSprite } from '@pixelrpg/gjs'

import { FIGURES } from './figures.ts'
import { creditNames } from './new-game-names.ts'
import { parseStarterPacks, type StarterPack } from './starter-packs.ts'
import { TEMPLATES_ROOT } from './templates.ts'

/** A pack plus where its files are and the picture its card shows. */
export interface StarterPackEntry {
  pack: StarterPack
  /** Absolute path of the sprite-set descriptor the pack copies. */
  descriptorPath: string
  /** The whole sheet, or `null` when its image cannot be read. */
  preview: Gdk.Texture | null
}

function readJson(path: string): unknown {
  try {
    const [ok, bytes] = GLib.file_get_contents(path)
    return ok ? JSON.parse(new TextDecoder().decode(bytes)) : null
  } catch {
    return null
  }
}

function loadPreview(descriptorPath: string): Gdk.Texture | null {
  const imageFile = (readJson(descriptorPath) as { image?: { path?: unknown } } | null)?.image?.path
  if (typeof imageFile !== 'string') return null
  try {
    return Gdk.Texture.new_from_filename(GLib.build_filenamev([GLib.path_get_dirname(descriptorPath), imageFile]))
  } catch {
    return null
  }
}

let catalog: readonly StarterPackEntry[] | undefined

/**
 * The packs the app offers, read once, read from `games/starter-packs.json`. A
 * missing or broken catalogue is an empty shelf, never an error: the
 * shelf hides until a pack exists.
 */
export function loadStarterPacks(): readonly StarterPackEntry[] {
  catalog ??= parseStarterPacks(readJson(`${TEMPLATES_ROOT}/starter-packs.json`)).map((shipped) => {
    const { credit } = shipped
    // In the language of the app, as a new game has them.
    const pack = { ...shipped, credit: { ...credit, name: creditNames()[credit.id] ?? credit.name } }
    const descriptorPath = `${TEMPLATES_ROOT}/${pack.spriteSet}`
    return { pack, descriptorPath, preview: loadPreview(descriptorPath) }
  })
  return catalog
}

/** The figures a new `templateId` can wear, each as it looks at you. One that cannot be read is left out. */
export function loadFigures(templateId: string): { id: string; label: string; picture: Gdk.Paintable }[] {
  return FIGURES.flatMap(({ id, label }) => {
    const entry = loadStarterPacks().find(({ pack }) => pack.id === id && pack.pictures[templateId])
    const sheet = entry && (readJson(entry.descriptorPath) as SpriteSetData | null)
    const sprite = sheet?.sprites.find((cell) => cell.id === entry?.pack.pictures[templateId]?.[0])
    if (!entry?.preview || !sheet || !sprite) return []
    const { spriteWidth: width, spriteHeight: height } = sheet
    const cell = GdkSprite.fromSubTexture(entry.preview, sprite.col * width, sprite.row * height, width, height)
    return [{ id, label, picture: cell.createPaintable({ keepAspectRatio: true }) }]
  })
}

/** The packs a shelf offers. */
export function loadShelfPacks(): readonly StarterPackEntry[] {
  return loadStarterPacks().filter(({ pack }) => !pack.companion)
}

/** The packs one paints a map with. */
export function loadTilesetPacks(): readonly StarterPackEntry[] {
  return loadShelfPacks().filter(({ pack }) => !pack.figure)
}
