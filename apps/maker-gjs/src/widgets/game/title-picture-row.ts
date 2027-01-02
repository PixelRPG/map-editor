import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { choicePickerRow } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { choosePictureFile } from '../../services/project-dialogs.ts'
import type { TitleDrawing } from '../../services/title-edit.ts'

const PICTURE_PX = 48
/** In front of the path of a file that is not in the project yet. */
const FILE = 'file:'

/** The title page as the Start page shows it. */
export interface TitleModel {
  readonly isOn: boolean
  readonly picture: { readonly name: string; readonly file: string } | null
  /** What the project has, each with its file. */
  readonly drawings: readonly TitleDrawing[]
}

export type TitlePictureChoice = { drawing: string } | { file: string } | null

/** The row for the picture behind the title page: the project's own ones, a file, or none. */
export class TitlePictureRow {
  readonly row: Adw.ActionRow
  private _model: TitleModel | null = null
  private readonly _select: (value: string) => void
  private readonly _picture = pictureAt('')

  constructor(onChosen: (picture: TitlePictureChoice) => void) {
    const { row, select } = choicePickerRow({
      title: _('Picture of the title page'),
      current: '',
      choices: () => this._model?.drawings ?? [],
      emptyText: _('Choose one from your computer.'),
      choicePicture: (value) => pictureAt(this._model?.drawings.find((drawing) => drawing.value === value)?.path ?? ''),
      add: {
        title: _('Picture from a file…'),
        run: (anchor, picked) =>
          choosePictureFile(anchor.get_root() as Gtk.Window | null, _('Images'), 'image/*', (path) =>
            picked(FILE + path),
          ),
      },
      describe: () => this._model?.picture?.name ?? _('No picture yet'),
      onPick: (value) => {
        if (value === '') onChosen(null)
        else onChosen(value.startsWith(FILE) ? { file: value.slice(FILE.length) } : { drawing: value })
        this.show(this._model)
      },
    })
    this.row = row
    this._select = select
  }

  show(model: TitleModel | null): void {
    this._model = model
    this.row.set_sensitive(model?.isOn ?? false)
    setPicture(this._picture, model?.picture?.file ?? '')
    // An unseen picture would still push the title in.
    const isIn = this._picture.get_parent() !== null
    if (this._picture.visible && !isIn) this.row.add_prefix(this._picture)
    else if (!this._picture.visible && isIn) this.row.remove(this._picture)
    // Its own value only says whether there is something to clear.
    this._select(model?.picture ? model.picture.file : '')
  }
}

function pictureAt(file: string): Gtk.Image {
  const image = new Gtk.Image({ pixelSize: PICTURE_PX, valign: Gtk.Align.CENTER })
  setPicture(image, file)
  return image
}

function setPicture(image: Gtk.Image, file: string): void {
  // A friend's picture may still be on its way.
  const isThere = file !== '' && GLib.file_test(file, GLib.FileTest.EXISTS)
  if (isThere) image.set_from_file(file)
  image.set_visible(isThere)
}
