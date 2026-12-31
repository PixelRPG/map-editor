import type Gtk from '@girs/gtk-4.0'
import { isClear, type Picture } from '@pixelrpg/drawing'
import type { WornSheet } from '@pixelrpg/engine'
import {
  askWhere,
  loadPictureSheet,
  pixelsOf,
  pngOf,
  presentPictureDialog,
  textureOf,
  Where,
  type WhereQuestion,
} from '@pixelrpg/gjs'
import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _, ngettext, pgettext } from 'gettext'

import { type ClothesUse, clothesUse, type Wearer, wardrobeOf } from './clothes.ts'
import {
  canDrawClothes,
  CLOTHES_SIDES,
  clothesSheet,
  rolesOfSides,
  sidesAfter,
  sidesInPlace,
  standingCell,
} from './clothes-drawing.ts'
import { following, inGame } from './draw-on-picture.ts'
import { drawPicture } from './draw-picture.ts'
import { drawingAround } from './drawing-around.ts'
import { useWords } from './picture-use-words.ts'
import type { ProjectStore } from './project-store.ts'

const SHEET_ID = 'own-clothes'

/** Somebody wants to draw what an item looks like on a figure. */
export interface ClothesWish {
  /** The id of the item, or of its form while it has none: an unfinished drawing comes back only there. */
  readonly itemId: string
  /** What the item is called now; may be empty. */
  readonly itemName: string
  readonly wearer: Pick<Wearer, 'figure' | 'name'>
  /** The sheet to go on with. */
  readonly spriteSetId: string | null
  /** What the item wears in the form now, on every figure. */
  readonly sheets: readonly WornSheet[]
}

/**
 * They are done. `spriteSetId`: what the figure wears now, `null` when everything was wiped. `loose`: a sheet
 * that is worth nothing unless the item is saved with it.
 */
export type OnClothesDrawn = (spriteSetId: string | null, loose: string | null) => void

/** The names of the sides, in the order in which they are drawn. */
const sideNames = (): string[] => [
  // Translators: what a picture of clothes shows, on a small button: somebody seen from the front.
  pgettext('side of a figure', 'Front'),
  // Translators: what a picture of clothes shows, on a small button: somebody seen from the side.
  pgettext('side of a figure', 'Side'),
  // Translators: what a picture of clothes shows, on a small button: somebody seen from behind.
  pgettext('side of a figure', 'Back'),
]

/**
 * Let somebody draw clothes for a figure, which lies faintly below from three sides. Clothes that
 * are there are drawn on where they are, each stroke at once and with an Undo that lasts. A new sheet is
 * made for the first ones, for a figure that shall look different from the others who wear them, and for
 * a sheet in which not every side has a place of its own.
 */
export async function drawClothes(
  store: ProjectStore,
  parent: Gtk.Widget,
  wish: ClothesWish,
  onDrawn: OnClothesDrawn,
): Promise<void> {
  const { itemId, itemName, wearer, spriteSetId } = wish
  const { resource } = store
  const [figure, clothes] = await Promise.all(
    [wearer.figure, spriteSetId].map((id) => (id ? sheetWithPixels(store, id) : null)),
  )
  if (!figure || store.resource !== resource || !canDrawClothes(figure.data, clothes?.data)) return
  const seen = (sheet: typeof figure | null) =>
    CLOTHES_SIDES.map((side) => (sheet ? standingCell(sheet.data, sheet.image, side) : undefined))
  const [below, before] = [seen(figure), seen(clothes)]
  if (spriteSetId && clothes) {
    const use = clothesUse(spriteSetId, wish, store.items())
    const places = sidesInPlace(clothes.data)
    const note = use.isShared ? whoWears(store, use) : null
    const why = whyAskedAboutClothes(store, use)
    const at = before.findIndex(Boolean)
    const where =
      places && note && before[at]
        ? await whereOf(store, parent, { picture: before[at], below: below[at], why })
        : Where.Everywhere
    if (!where || store.resource !== resource || !parent.get_root()) return
    if (places && where === Where.Everywhere) {
      await drawOnClothes(store, parent, { spriteSetId, places, below, name: wearer.name, note }, onDrawn)
      return
    }
  }
  let isWiped = false
  await drawPicture(
    store,
    parent,
    (place) => (isWiped ? onDrawn(null, null) : onDrawn(place.spriteSetId, place.spriteSetId)),
    {
      id: `${itemId}/${wearer.figure}`,
      name: wearer.name,
      size: { width: figure.data.spriteWidth, height: figure.data.spriteHeight },
      pictures: sideNames().map((name, i) => ({ name, below: below[i], start: before[i] })),
      async keep(pictures) {
        const sides = sidesAfter(pictures, before)
        isWiped = !sides
        // Nothing to see any more: the item goes without, and nothing new is stored.
        if (!sides) return { spriteSetId: spriteSetId ?? wearer.figure, spriteId: 0 }
        // Translators: the name of a picture of clothes: the item, and in brackets who it was drawn for. "Hat (Child)".
        const name = fillPlaceholders(_('%s (%s)'), itemName || _('Clothes'), wearer.name)
        const { data, image } = clothesSheet(sides, { id: SHEET_ID, name, figure: figure.data })
        const png = pngOf(textureOf(image))
        const added = png && (await store.importSpriteSet({ sourcePath: '', image: png, data }, { isShown: true }))
        return added ? { spriteSetId: added.id, spriteId: 0 } : null
      },
    },
  )
}

async function whereOf(
  store: ProjectStore,
  parent: Gtk.Widget,
  question: Omit<WhereQuestion, 'ground'>,
): Promise<Where | null> {
  const { around } = await drawingAround(store)
  return parent.get_root() ? askWhere(parent, { ...question, ground: around.ground }) : null
}

function namesOf({ resource }: ProjectStore, { figures }: ClothesUse): string[] {
  const { wearers } = wardrobeOf(resource ?? { data: null, spriteSets: new Map() })
  return wearers.filter(({ figure }) => figures.includes(figure)).map(({ name }) => name)
}

/** Why somebody is asked before clothes change for everybody. */
function whyAskedAboutClothes(store: ProjectStore, use: ClothesUse): string {
  const names = namesOf(store, use)
  // Translators: why the game asks before clothes are changed. The list is names: "Child, Robin".
  const byWhom = _('These clothes are worn by: %s.').replace('%s', () => names.join(', '))
  // Translators: why the game asks before clothes are changed: this many items look like them when worn.
  const items = ngettext('These clothes belong to %d item.', 'These clothes belong to %d items.', use.items)
  return [
    ...(names.length > 1 ? [byWhom] : []),
    ...(use.items > 1 ? [items.replace('%d', String(use.items))] : []),
  ].join(' ')
}

/** Who looks different with these clothes, in one line. */
function whoWears(store: ProjectStore, use: ClothesUse): string {
  const { items } = use
  const names = namesOf(store, use)
  return [
    ...(items > 1 ? [useWords({ maps: 0, times: 0, things: 0, items })] : []),
    // Translators: who wears the clothes one is about to change: "Seen on: Child, Robin".
    ...(names.length > 1 ? [_('Seen on: %s').replace('%s', () => names.join(', '))] : []),
  ].join(' · ')
}

interface ClothesThere {
  readonly spriteSetId: string
  /** The picture of each side. */
  readonly places: readonly number[]
  readonly below: ReadonlyArray<Picture | undefined>
  readonly name: string
  readonly note: string | null
}

/** The page on clothes the game has. */
async function drawOnClothes(
  store: ProjectStore,
  parent: Gtk.Widget,
  { spriteSetId, places, below, name, note }: ClothesThere,
  onDrawn: OnClothesDrawn,
): Promise<void> {
  const { resource, pictures } = store
  const { ramps, around } = await drawingAround(store)
  const sides = places.map((spriteId) => ({ spriteSetId, spriteId }))
  const now = () => sides.map((side) => pictures.read(side))
  const [start] = now()
  if (!start || store.resource !== resource || !parent.get_root()) return
  presentPictureDialog(parent, {
    size: start,
    name,
    note: note ?? undefined,
    papers: now().map((picture, at) => ({
      name: sideNames()[at],
      below: below[at],
      // An empty side invites to draw, like a new one.
      start: picture && !isClear(picture) ? picture : null,
      inGame: inGame(store, sides[at]),
    })),
    ramps,
    around,
    follow: following(store, spriteSetId),
    async onDone() {
      if (store.resource !== resource) return true
      const isDrawn = now().map((picture) => !!picture && !isClear(picture))
      store.sheets.mutateSpriteSetData(spriteSetId, (data) => {
        const roles = data.characterAnimations ?? []
        const missing = rolesOfSides(places, isDrawn).filter(({ id }) => !roles.some((role) => role.id === id))
        if (missing.length === 0) return false
        data.characterAnimations = [...roles, ...missing]
      })
      if (isDrawn.some(Boolean)) onDrawn(spriteSetId, null)
      else onDrawn(null, spriteSetId)
      return true
    },
  })
}

async function sheetWithPixels(store: ProjectStore, id: string) {
  const sheet = await loadPictureSheet(store.resource?.spriteSets.get(id))
  const texture = sheet?.imageTexture?.texture
  const image: Picture | null = texture ? pixelsOf(texture) : null
  return sheet && image ? { data: sheet.data, image } : null
}
