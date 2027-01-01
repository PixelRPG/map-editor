import type Gtk from '@girs/gtk-4.0'

import { drawLook } from './draw-figure.ts'
import { drawOn } from './draw-on-picture.ts'
import type { ProjectStore } from './project-store.ts'
import { presentProposals } from '../widgets/proposals-dialog.ts'
import { nameOfProposal } from './proposal-line.ts'
import { Proposals, type WaitingProposal } from './proposals.ts'

/** The page with the picture or the figure it is for. Nobody is asked where it is to change: the proposal is for what the game has. */
export function openProposal(
  store: ProjectStore,
  parent: Gtk.Widget,
  { place, isForFigure }: WaitingProposal,
): Promise<void> {
  return isForFigure ? drawLook(store, parent, place.spriteSetId) : drawOn(store, parent, place)
}

/** The list of all that wait, each with the way to its page. */
export function listProposals(store: ProjectStore, parent: Gtk.Widget): void {
  const path = store.resource?.path
  if (!path) return
  const proposals = new Proposals(path)
  presentProposals(parent, {
    waiting: () => proposals.waiting((place) => store.pictures.read(place)),
    nameOf: (proposal) => nameOfProposal(store, proposal),
    open: (above, proposal) => void openProposal(store, above, proposal),
    follow: (changed) => proposals.follow(changed),
  })
}
