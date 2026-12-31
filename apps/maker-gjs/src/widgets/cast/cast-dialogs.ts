import type Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation, CharacterDefinition } from '@pixelrpg/engine'
import {
  AddAnimationDialog,
  type GdkSpriteSetResource,
  firstSpriteId,
  type PictureSizes,
  type NewPicture,
  type SpriteSetChoice,
} from '@pixelrpg/gjs'

import { figureKinds, looksFor } from '../../services/new-figure.ts'
import { loadFigures } from '../../services/starter-pack-catalog.ts'
import type { DrawOwnLook, FigureCard } from '../objects/figure-choice.ts'
import { presentOwnPicture } from '../tiles/tiles-dialogs.ts'
import { type NewFigureAnswers, presentNewFigureDialog } from './new-figure-dialog.ts'

/**
 * Dialogs the Cast view presents. Each takes only the callbacks its dialog
 * can fire; a host that hasn't bound one yet returns `undefined` from the
 * async ones, which short-circuits the follow-up instead of throwing.
 */

/** What the new-character dialog asks of the host while it is open. */
export interface NewFigureActions {
  listSpriteSets(): SpriteSetChoice[]
  loadPreview(spriteSetId: string): Promise<GdkSpriteSetResource | null> | undefined
  /** The hero of the game and what they wear; `null` while there is none. */
  hero(): CharacterDefinition | null
  names(): string[]
  createFigure(answers: NewFigureAnswers): void
  pictureSizes(): PictureSizes | undefined
  readonly drawOwnLook: DrawOwnLook
}

/** Present "New character": who it is, then the name and the look. */
export function presentNewFigure(parent: Gtk.Widget, actions: NewFigureActions): void {
  const hero = actions.hero()
  const heroLook = hero?.spriteSetId ?? null
  const inProject = (id: string, label: string): FigureCard => ({
    id,
    label,
    picture: Promise.resolve(actions.loadPreview(id)).then(
      (sheet) => sheet?.getSprite(firstSpriteId(sheet.data))?.createPaintable({ keepAspectRatio: true }) ?? null,
    ),
  })
  const cards = actions.listSpriteSets().map(({ id, name }) => inProject(id, name))
  presentNewFigureDialog(
    parent,
    {
      kinds: figureKinds(hero !== null),
      existingNames: actions.names(),
      looksOf: (kind) =>
        looksFor(kind, cards, [...(kind === 'pet' ? loadFigures('enemy') : []), ...loadFigures('npc')], heroLook),
      askOwnPicture: (from, onChosen) => presentOwnPicture(from, onChosen, actions.pictureSizes()),
      drawOwnLook: actions.drawOwnLook,
    },
    (answers) => actions.createFigure(answers),
  )
}

/** The character + sheet the frame editor opens against. */
export interface AnimationDialogContext {
  character: CharacterDefinition
  spriteSet: GdkSpriteSetResource | null
  existing: CharacterAnimation | null
  /** The host's UI tier: Full adds times in milliseconds and the onion skin. */
  fullView: boolean
}

/** Where a finished animation goes — the sheet-owned mutators. */
export interface AnimationActions {
  /** `pictures`: those of the animation that are not on the sheet yet. */
  add(animation: CharacterAnimation, pictures: readonly NewPicture[]): void
  edit(originalId: string, animation: CharacterAnimation, pictures: readonly NewPicture[]): void
}

/**
 * Open the frame editor on an existing animation or a brand-new one. Which
 * of the two signals the dialog emits follows from `context.existing`, so
 * only the matching mutator is wired.
 */
export function presentAnimationDialog(
  parent: Gtk.Widget,
  context: AnimationDialogContext,
  actions: AnimationActions,
): void {
  const dialog = new AddAnimationDialog()
  dialog.fullView = context.fullView
  dialog.setContext(context.character, context.spriteSet, context.existing ?? undefined)
  if (context.existing) {
    dialog.connect('animation-edited', (_d, originalId, animation, pictures) => {
      actions.edit(originalId, animation, pictures)
    })
  } else {
    dialog.connect('animation-created', (_d, animation, pictures) => {
      actions.add(animation, pictures)
    })
  }
  dialog.present(parent)
}
