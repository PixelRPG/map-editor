import type Gtk from '@girs/gtk-4.0'

import { wornSheetOf } from '@pixelrpg/engine'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'

import { wornBy } from './clothes.ts'
import { belowProposed, clothesNow, readProposed, sheetsOf } from './clothes-now.ts'
import { drawClothes } from './draw-clothes.ts'
import { drawLook } from './draw-figure.ts'
import { drawOn } from './draw-on-picture.ts'
import type { ProjectStore } from './project-store.ts'
import { presentProposals } from '../widgets/proposals-dialog.ts'
import { nameOfProposal } from './proposal-line.ts'
import { itemNameHere, namesOfLook } from './picture-name.ts'
import { type ClothesOnFigure, Proposals, type WaitingProposal } from './proposals.ts'

/** The page with the picture or the figure it is for. Nobody is asked where it is to change: the proposal is for what the game has. */
export function openProposal(
  store: ProjectStore,
  parent: Gtk.Widget,
  { place, isForFigure, clothes }: WaitingProposal,
): Promise<void> {
  if (clothes) return drawClothesOf(store, parent, clothes)
  return isForFigure ? drawLook(store, parent, place.spriteSetId) : drawOn(store, parent, place)
}

/** The page with what an item looks like on a figure. What is drawn there belongs to the item at once: there is no form to save. */
async function drawClothesOf(store: ProjectStore, parent: Gtk.Widget, clothes: ClothesOnFigure): Promise<void> {
  const { data, resource } = store
  const now = clothesNow(store, clothes)
  if (!data || !now) return
  const { item, spriteSetId } = now
  const locale = uiLocale()
  const wish = {
    itemId: item.id,
    itemName: itemNameHere(item, data, locale),
    wearer: { figure: clothes.figure, name: namesOfLook(data, clothes.figure, locale).join(', ') },
    spriteSetId,
    sheets: sheetsOf(item),
    isForAll: true,
  }
  await drawClothes(store, parent, wish, (drawn) => {
    const last = store.resource === resource && store.items().find(({ id }) => id === item.id)
    if (!last || wornSheetOf(last, clothes.figure) === (drawn ?? undefined)) return
    const { sheets: _before, ...look } = last.look ?? {}
    const sheets = wornBy(sheetsOf(last), clothes.figure, drawn)
    store.upsertItem({ ...last, look: { ...look, ...(sheets.length > 0 ? { sheets } : {}) } }, last)
  })
}

/** The list of all that wait, each with the way to its page. */
export function listProposals(store: ProjectStore, parent: Gtk.Widget): void {
  const path = store.resource?.path
  if (!path) return
  const proposals = new Proposals(path)
  presentProposals(parent, {
    waiting: () => proposals.waiting(readProposed(store)),
    below: (proposal) => belowProposed(store, proposal),
    nameOf: (proposal) => nameOfProposal(store, proposal),
    open: (above, proposal) => void openProposal(store, above, proposal),
    follow: (changed) => proposals.follow(changed),
  })
}
