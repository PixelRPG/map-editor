import {
  CREDIT_ROLES,
  type CreditEntry,
  isHttpUrl,
  iterateSpriteGrid,
  type SpriteGridCell,
  type SpriteSetData,
  type SpriteSetReference,
} from '@pixelrpg/engine'

/**
 * Starter packs — ready-made tilesets a child can add with one tap
 * (REDESIGN § 6.5). A pack is CONTENT: `games/starter-packs.json` names
 * it, points at a sprite set already in the repo and records the credit
 * the licence asks for. This module is the pure half — parsing that
 * file, deciding what a card shows, and merging the credit — so the rules
 * can be specced headlessly; the copy itself is `ProjectStore.addStarterPack`.
 *
 * Idempotency rule: a pack's id IS the id of the sprite set it adds and
 * of the credit it writes. Adding a pack that is already there changes
 * nothing, so a double tap, a peer who added it first and a project
 * made from `blank-starter` (which ships the first pack) all converge.
 */

export interface StarterPack {
  /** Stable id; also the id of the sprite set the pack adds to a project. */
  id: string
  /** Shown on the card; only the figures of `figures.ts` have a translation. */
  name: string
  /** Sprite-set descriptor, relative to the `games/` directory. */
  spriteSet: string
  /** The part of the sheet its card shows, in tiles; the whole sheet without one. */
  cover?: PackCover
  /** Licence as it reads on the card, e.g. `CC0`. */
  license: string
  /** Written to the project's credits when the pack is added. */
  credit: CreditEntry
  /** Which of its sprites fit a new thing, by template id; `key` is a gate's key. */
  pictures: Readonly<Record<string, ThingPictureIds>>
  /** Somebody to meet, not ground to paint with: kept off the shelves of the map. */
  figure?: true
  /** On no shelf at all: one picture for one new thing, brought along with it, or clothes for a figure. */
  companion?: true
}

/** A block of tiles of a sheet. */
export interface PackCover {
  readonly col: number
  readonly row: number
  readonly columns: number
  readonly rows: number
}

/** The thing's sprite, then the sprite of its `open` state where it has one. */
export type ThingPictureIds = readonly [shut: number, open?: number]

/** A part of an image, in its pixels. */
export type SheetRegion = Pick<SpriteGridCell, 'x' | 'y' | 'width' | 'height'>

/** What a card offers, given what the project and the open map already hold. */
export type StarterPackState =
  /** Not in the project: a tap copies it in and puts it on the map. */
  | 'new'
  /** In the project, not on this map: a tap puts it on the map. */
  | 'attach'
  /** On this map: a tap just paints with it. */
  | 'added'

export interface StarterPackCardModel {
  id: string
  name: string
  license: string
  state: StarterPackState
  /** Somebody to meet: a shelf shows them only when asked. */
  figure?: true
}

const PACK_ID = /^[a-z0-9][a-z0-9-]*$/

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function parseCredit(raw: unknown): CreditEntry | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const id = text(r.id)
  const name = text(r.name)
  const role = CREDIT_ROLES.find((candidate) => candidate === r.role)
  if (!id || !name || !role) return null
  const entry: CreditEntry = { id, role, name }
  const license = text(r.license)
  const url = text(r.url)
  if (license) entry.license = license
  if (url && isHttpUrl(url)) entry.url = url
  return entry
}

function parsePictures(raw: unknown): StarterPack['pictures'] {
  const pictures: Record<string, ThingPictureIds> = {}
  if (typeof raw !== 'object' || raw === null) return pictures
  for (const [templateId, ids] of Object.entries(raw)) {
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 2) continue
    if (!ids.every((id) => Number.isInteger(id) && id >= 0)) continue
    pictures[templateId] = ids as unknown as ThingPictureIds
  }
  return pictures
}

function parseCover(raw: unknown): PackCover | undefined {
  const { col, row, columns, rows } = (raw ?? {}) as Partial<Record<keyof PackCover, unknown>>
  const isAtLeast = (value: unknown, least: number): value is number =>
    Number.isInteger(value) && Number(value) >= least
  if (!isAtLeast(col, 0) || !isAtLeast(row, 0) || !isAtLeast(columns, 1) || !isAtLeast(rows, 1)) return undefined
  return { col, row, columns, rows }
}

/** A path that stays inside `games/`: relative, no `..`, no backslash. */
function isContainedPath(path: string): boolean {
  return path.length > 0 && !path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..')
}

/** Whether a pack is one to paint maps with: no figure, and nothing that only comes along with another one. */
export const paintsMaps = ({ companion, figure }: Pick<StarterPack, 'companion' | 'figure'>): boolean =>
  !companion && !figure

/**
 * The packs a catalogue file describes. An entry without a usable id,
 * name, path, licence or credit is dropped rather than shown half-made;
 * a repeated id keeps its first entry.
 */
export function parseStarterPacks(json: unknown): StarterPack[] {
  const list = (json as { packs?: unknown } | null)?.packs
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const packs: StarterPack[] = []
  for (const raw of list) {
    if (typeof raw !== 'object' || raw === null) continue
    const r = raw as Record<string, unknown>
    const id = text(r.id)
    const name = text(r.name)
    const spriteSet = text(r.spriteSet)
    const license = text(r.license)
    const credit = parseCredit(r.credit)
    if (!PACK_ID.test(id) || seen.has(id) || !name || !license || !credit || !isContainedPath(spriteSet)) continue
    seen.add(id)
    const pack: StarterPack = { id, name, spriteSet, license, credit, pictures: parsePictures(r.pictures) }
    const cover = parseCover(r.cover)
    if (cover) pack.cover = cover
    if (r.figure === true) pack.figure = true
    if (r.companion === true) pack.companion = true
    packs.push(pack)
  }
  return packs
}

/**
 * The shelf's cards. `mapSpriteSetIds` is `null` when no map is open,
 * where "in the project" is the best answer there is.
 */
export function shelfModel(
  packs: readonly StarterPack[],
  projectSpriteSetIds: ReadonlySet<string>,
  mapSpriteSetIds: ReadonlySet<string> | null,
): StarterPackCardModel[] {
  return packs.map(({ id, name, license, figure }) => {
    const onMap = mapSpriteSetIds?.has(id) ?? projectSpriteSetIds.has(id)
    const state: StarterPackState = onMap ? 'added' : projectSpriteSetIds.has(id) ? 'attach' : 'new'
    return { id, name, license, state, ...(figure && { figure }) }
  })
}

/**
 * `list` with the pack's credit in it. The very same array comes back
 * when the credit is already there — by id, or by the same name and role
 * typed in by hand — so the caller can skip the write.
 */
export function mergePackCredit(list: readonly CreditEntry[], credit: CreditEntry): readonly CreditEntry[] {
  const name = credit.name.toLowerCase()
  const present = list.some((c) => c.id === credit.id || (c.role === credit.role && c.name.toLowerCase() === name))
  return present ? list : [...list, credit]
}

/**
 * The reference that puts sprite set `id` on a map, with the path as a map
 * file sees it. `firstGid` counts within that map: the reference in the project
 * file is no source for it, the shipped games have none there.
 */
export function mapReferenceForSpriteSet(id: string, firstGid: number): SpriteSetReference {
  return { id, path: `../spritesets/${id}.json`, type: 'spriteset', firstGid }
}

/** `refs` plus `ref`; the same array when a reference to that set is already there. */
export function attachSpriteSetReference(
  refs: readonly SpriteSetReference[],
  ref: SpriteSetReference,
): readonly SpriteSetReference[] {
  return refs.some((r) => r.id === ref.id) ? refs : [...refs, ref]
}

/** The part of the image that stands for a pack: its cover, else the first of its pictures for a figure. */
export function coverOf(
  { cover, figure, pictures }: Pick<StarterPack, 'cover' | 'figure' | 'pictures'>,
  sheet: SpriteSetData,
): SheetRegion | undefined {
  if (!cover) return figure && cellOfPicture(sheet, Object.values(pictures)[0]?.[0])
  const { col, row, columns, rows } = cover
  const cells = [...iterateSpriteGrid(sheet)]
  const first = cells.find((cell) => cell.col === col && cell.row === row)
  const last = cells.find((cell) => cell.col === col + columns - 1 && cell.row === row + rows - 1)
  if (!first || !last) return undefined
  return { x: first.x, y: first.y, width: last.x + last.width - first.x, height: last.y + last.height - first.y }
}

/** Where the picture `id` lies in the image of its sheet, which may have gaps between its tiles. */
export function cellOfPicture(sheet: SpriteSetData, id: number | undefined): SpriteGridCell | undefined {
  const sprite = sheet.sprites.find((one) => one.id === id)
  return sprite && iterateSpriteGrid(sheet).find(({ col, row }) => col === sprite.col && row === sprite.row)
}
