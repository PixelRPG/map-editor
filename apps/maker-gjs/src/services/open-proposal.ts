import type Gtk from '@girs/gtk-4.0'

import { drawLook } from './draw-figure.ts'
import { drawOn } from './draw-on-picture.ts'
import type { ProjectStore } from './project-store.ts'
import type { WaitingProposal } from './proposals.ts'

/** The page with the picture or the figure it is for. Nobody is asked where it is to change: the proposal is for what the game has. */
export function openProposal(
  store: ProjectStore,
  parent: Gtk.Widget,
  { place, isForFigure }: WaitingProposal,
): Promise<void> {
  return isForFigure ? drawLook(store, parent, place.spriteSetId) : drawOn(store, parent, place)
}
