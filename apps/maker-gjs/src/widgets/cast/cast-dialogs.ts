import type Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation, CharacterDefinition } from '@pixelrpg/engine'
import {
  AddAnimationDialog,
  type GdkSpriteSetResource,
  NewCharacterDialog,
  presentWithField,
  type PictureSizes,
  type NewCharacterDraft,
  type NewPicture,
  type SpriteSetChoice,
  type SpriteSetImportResult,
} from '@pixelrpg/gjs'

import { presentOwnPicture } from '../tiles/tiles-dialogs.ts'

/**
 * Dialogs the Cast view presents. Each takes only the callbacks its dialog
 * can fire; a host that hasn't bound one yet returns `undefined` from the
 * async ones, which short-circuits the follow-up instead of throwing.
 */

/** What the new-character dialog asks of the host while it is open. */
export interface NewCharacterActions {
  listSpriteSets(): SpriteSetChoice[]
  loadPreview(spriteSetId: string): Promise<GdkSpriteSetResource | null> | undefined
  importSpriteSet(result: SpriteSetImportResult): Promise<SpriteSetChoice | null> | undefined
  createCharacter(draft: NewCharacterDraft): void
  pictureSizes(): PictureSizes | undefined
}

/**
 * Present the new-character dialog. A sprite set imported from inside the
 * dialog is fed straight back into its picker.
 */
export function presentNewCharacterDialog(parent: Gtk.Widget, actions: NewCharacterActions): void {
  const dialog = new NewCharacterDialog()
  dialog.connect('spriteset-activated', (_d: NewCharacterDialog, id: string) => {
    void actions.loadPreview(id)?.then((resource) => dialog.setPreview(resource ?? null))
  })
  dialog.connect('import-spriteset-requested', () => {
    const add = (result: SpriteSetImportResult) => {
      void actions.importSpriteSet(result)?.then((choice) => {
        if (choice) dialog.addSpriteSet(choice)
      })
    }
    presentOwnPicture(parent, add, actions.pictureSizes())
  })
  dialog.connect('character-created', (_d: NewCharacterDialog, draft: NewCharacterDraft) => {
    actions.createCharacter(draft)
  })
  dialog.setSpriteSets(actions.listSpriteSets())
  presentWithField(dialog, dialog.nameField, parent)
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
