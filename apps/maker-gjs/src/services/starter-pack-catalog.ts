import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type { SpriteSetData } from '@pixelrpg/engine'

import { GdkSprite, type StarterPackCard } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { FIGURES } from './figures.ts'
import { creditNames } from './new-game-names.ts'
import {
  cellOfPicture,
  coverOf,
  paintsMaps,
  parseStarterPacks,
  type SheetRegion,
  shelfModel,
  type StarterPack,
} from './starter-packs.ts'
import { TEMPLATES_ROOT } from './templates.ts'

/** A pack plus where its files are and the picture its card shows. */
export interface StarterPackEntry {
  pack: StarterPack
  /** Absolute path of the sprite-set descriptor the pack copies. */
  descriptorPath: string
  /** The whole sheet, or `null` when its image cannot be read. */
  preview: Gdk.Texture | null
  /** The part of the sheet that stands for it. */
  cover?: SheetRegion
}

/** The sheet of a pack as it is in the file. */
export function sheetOfPack({ descriptorPath }: Pick<StarterPackEntry, 'descriptorPath'>): SpriteSetData | null {
  return readJson(descriptorPath) as SpriteSetData | null
}

function readJson(path: string): unknown {
  try {
    const [ok, bytes] = GLib.file_get_contents(path)
    return ok ? JSON.parse(new TextDecoder().decode(bytes)) : null
  } catch {
    return null
  }
}

function loadPreview(sheet: SpriteSetData | null, descriptorPath: string): Gdk.Texture | null {
  const imageFile: unknown = sheet?.image?.path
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
    const sheet = readJson(descriptorPath) as SpriteSetData | null
    const cover = sheet ? coverOf(pack, sheet) : undefined
    return { pack, descriptorPath, preview: loadPreview(sheet, descriptorPath), ...(cover && { cover }) }
  })
  return catalog
}

let shippedSheets: ReadonlyMap<string, string> | undefined

/** The sheet `id` as we ship it, and where its picture is; `null` for one somebody made. Without the previews, which take long to read. */
export function shippedSheetOf(id: string): { readonly data: SpriteSetData; readonly imagePath: string } | null {
  shippedSheets ??= new Map(
    parseStarterPacks(readJson(`${TEMPLATES_ROOT}/starter-packs.json`)).map((pack) => [pack.id, pack.spriteSet]),
  )
  const path = shippedSheets.get(id)
  const data = path && (readJson(`${TEMPLATES_ROOT}/${path}`) as SpriteSetData | null)
  if (!path || !data?.image) return null
  return { data, imagePath: `${GLib.path_get_dirname(`${TEMPLATES_ROOT}/${path}`)}/${data.image.path}` }
}

/** The picture a pack has for a new `templateId`; `null` for one that cannot be read. */
function packPicture(entry: StarterPackEntry, templateId: string): Gdk.Paintable | null {
  const { pack, preview } = entry
  const sheet = sheetOfPack(entry)
  const cell = sheet && cellOfPicture(sheet, pack.pictures[templateId]?.[0])
  if (!preview || !cell) return null
  return GdkSprite.fromSubTexture(preview, cell.x, cell.y, cell.width, cell.height).createPaintable({
    keepAspectRatio: true,
  })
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
  return loadStarterPacks().filter(({ pack }) => paintsMaps(pack))
}

/** The cards for `packs`, `mapSpriteSets` being `null` where no map is open. */
export function packCards(
  packs: readonly StarterPackEntry[],
  projectSpriteSets: readonly { readonly id: string }[] = [],
  mapSpriteSets: readonly { readonly id: string }[] | null = null,
): StarterPackCard[] {
  const idsOf = (sets: readonly { readonly id: string }[]) => new Set(sets.map(({ id }) => id))
  const model = shelfModel(
    packs.map(({ pack }) => pack),
    idsOf(projectSpriteSets),
    mapSpriteSets && idsOf(mapSpriteSets),
  )
  return model.map((card, i) => ({ ...card, name: _(card.name), preview: packs[i].preview, cover: packs[i].cover }))
}
