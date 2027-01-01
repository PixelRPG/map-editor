import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import type { CoachStore } from '../common/coach-marks.ts'
import { PicturePage, type PicturePageStart } from './picture-page.ts'

/** As much as a large window gives; a smaller one gives what it has, a phone all of it. */
const DIALOG_WIDTH = 1240
const DIALOG_HEIGHT = 900

/** The window of an app that keeps in mind what somebody was told. */
interface TellingWindow {
  readonly tipsTold?: CoachStore
}

export interface PictureDialogOptions extends PicturePageStart {
  /** The picture at this place after each stroke, `null` while it is as it was at the beginning. */
  onDrawn?(at: number, picture: Picture | null): void
  /** Tells whenever somebody else drew on a picture that is in the game, until the answer is called. */
  follow?(changed: () => void): () => void
  /** Finished; `null` for each that is as it was at the beginning. The page stays open when this answers `false`. */
  onDone(pictures: ReadonlyArray<Picture | null>): Promise<boolean>
}

/**
 * The drawing page over whatever asks for a picture, so a form with words that
 * are not stored yet stays open below it. Every way out is "done": nothing is
 * lost by Escape, and somebody who wants nothing of it starts over and leaves.
 */
export function presentPictureDialog(parent: Gtk.Widget, options: PictureDialogOptions): Adw.Dialog {
  const page = new PicturePage({ tips: (parent.get_root() as TellingWindow | null)?.tipsTold, ...options })
  const dialog = discardWhenClosed(
    new Adw.Dialog({
      title: page.title,
      contentWidth: DIALOG_WIDTH,
      contentHeight: DIALOG_HEIGHT,
      canClose: false,
      child: page,
    }),
  )
  let isLeaving = false
  const leave = async () => {
    if (isLeaving) return
    isLeaving = true
    try {
      page.finish()
      if (await options.onDone(page.changedPictures)) dialog.force_close()
    } finally {
      isLeaving = false
    }
  }
  let before = page.changedPictures
  signalsOf(page).connect(page, 'drawn', () => {
    const now = page.changedPictures
    // One step can change several: a proposal is taken on all sides.
    for (const [at, picture] of now.entries()) if (picture !== before[at]) options.onDrawn?.(at, picture)
    before = now
  })
  signalsOf(page).connect(page, 'done', () => void leave())
  signalsOf(dialog).connect(dialog, 'close-attempt', () => void leave())
  const stop = options.follow?.(() => page.readAgain())
  if (stop) signalsOf(dialog).onEnd(stop)
  dialog.set_focus(page.canvas)
  dialog.present(parent)
  return dialog
}
