import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { Colour, HousePart } from '@pixelrpg/drawing'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import type { PicturePart } from '../picture/picture-part.ts'
import { PullPage, type PullOnPage } from './pull-page.ts'

const DIALOG_WIDTH = 1100
const DIALOG_HEIGHT = 760

export interface PullDialogOptions {
  /** What the person calls it; only where it has a name already it is no proposal. */
  readonly name: string
  /** Whether it can be pulled already, so that somebody may want to have it as it was. */
  readonly isPulled: boolean
  readonly ground: PicturePart | null
  /** How wide a tile of the game is. */
  readonly tile: number
  /** What is on the page now, read anew after each tap. */
  read(): PullOnPage
  tapColumn(column: number): void
  tapRow(row: number): void
  tapDoor(x: number, y: number): void
  tapWindows(comeAgain: boolean): void
  tapLook(at: number): void
  tapOwnLook(): void
  takeColour(part: HousePart, colour: Colour): void
  /** Paint the pieces oneself; answers once that is done. */
  drawPieces(parent: Gtk.Widget): Promise<void>
  /** Tells whenever somebody else changed it; `null` = it is gone. Until the answer is called. */
  follow(changed: (isGone: boolean) => void): () => void
  /** The page stays open when this answers `false`. `null` = it is not to be pulled any more. */
  onDone(name: string | null): Promise<boolean>
}

/** Let somebody say how a picture gets larger as they pull it. Nothing is kept until they are done. */
export function presentPullDialog(parent: Gtk.Widget, options: PullDialogOptions): Adw.Dialog {
  const page = new PullPage(options)
  const dialog = discardWhenClosed(
    new Adw.Dialog({ title: page.title, contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT, child: page }),
  )
  let isLeaving = false
  const leave = async (name: string | null) => {
    if (isLeaving) return
    isLeaving = true
    try {
      if (await options.onDone(name)) dialog.force_close()
    } finally {
      isLeaving = false
    }
  }
  const show = () => page.setPull(options.read())
  const after =
    (tap: (...at: number[]) => void) =>
    (_page: PullPage, ...at: number[]) => {
      tap(...at)
      show()
    }
  const signals = signalsOf(page)
  signals.connect(
    page,
    'column-tapped',
    after((column) => options.tapColumn(column)),
  )
  signals.connect(
    page,
    'row-tapped',
    after((row) => options.tapRow(row)),
  )
  signals.connect(
    page,
    'door-tapped',
    after((x, y) => options.tapDoor(x, y)),
  )
  signals.connect(page, 'windows-tapped', (_page, comeAgain) => {
    options.tapWindows(comeAgain)
    show()
  })
  signals.connect(
    page,
    'look-tapped',
    after((at) => options.tapLook(at)),
  )
  signals.connect(
    page,
    'own-look-tapped',
    after(() => options.tapOwnLook()),
  )
  signals.connect(page, 'colour-taken', (_page, part, colour) => {
    options.takeColour(part as HousePart, colour)
    show()
  })
  signals.connect(page, 'pieces-wanted', () => void options.drawPieces(page).then(show))
  signals.connect(page, 'cancelled', () => dialog.close())
  signals.connect(page, 'stopped', () => void leave(null))
  signals.connect(page, 'done', () => void leave(page.called))
  signalsOf(dialog).onEnd(options.follow((isGone) => (isGone ? dialog.force_close() : show())))
  show()
  dialog.set_focus(page.view)
  dialog.present(parent)
  return dialog
}
