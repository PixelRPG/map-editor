import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type { SpriteSetData } from '@pixelrpg/engine'

import { GdkSprite } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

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

/** The picture a pack has for a new `templateId`; `null` for one that cannot be read. */
function packPicture({ pack, descriptorPath, preview }: StarterPackEntry, templateId: string): Gdk.Paintable | null {
  const sheet = readJson(descriptorPath) as SpriteSetData | null
  const sprite = sheet?.sprites.find((cell) => cell.id === pack.pictures[templateId]?.[0])
  if (!preview || !sheet || !sprite) return null
  const { spriteWidth: width, spriteHeight: height } = sheet
  const cell = GdkSprite.fromSubTexture(preview, sprite.col * width, sprite.row * height, width, height)
  return cell.createPaintable({ keepAspectRatio: true })
}

/** The figures a new `templateId` can wear, each as it looks at you. One that cannot be read is left out. */
export function loadFigures(templateId: string): { id: string; label: string; picture: Gdk.Paintable }[] {
  return FIGURES.flatMap(({ id, label }) => {
    const entry = loadStarterPacks().find(({ pack }) => pack.id === id && pack.pictures[templateId])
    const picture = entry && packPicture(entry, templateId)
    return picture ? [{ id, label: _(label), picture }] : []
  })
}

/** The picture that comes along with a new `templateId` where the project has none for it. */
export function loadPictureToCome(templateId: string): Gdk.Paintable | null {
  const entry = loadStarterPacks().find(({ pack }) => pack.pictures[templateId])
  return entry ? packPicture(entry, templateId) : null
}

/** The packs a shelf offers. */
export function loadShelfPacks(): readonly StarterPackEntry[] {
  return loadStarterPacks().filter(({ pack }) => !pack.companion)
}

/** The packs one paints a map with. */
export function loadTilesetPacks(): readonly StarterPackEntry[] {
  return loadShelfPacks().filter(({ pack }) => !pack.figure)
}
