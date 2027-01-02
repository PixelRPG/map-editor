import type { ComponentData } from '@pixelrpg/engine'
import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import type { PictureFor } from './picture-for-name.model.ts'
import { type Picture, type PictureSetChoice, shownSpriteId } from './picture-picker.model.ts'
import { presentPicturePicker } from './picture-picker-dialog.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'

const PREVIEW_PX = 40

export interface PictureRowOptions {
  /** Read on every draw and on every tap: the host re-sends them. */
  refOptions(): ComponentRefOptions
  readonly setKey: string
  /** What the pictures open with where none is chosen; for something, where it is left out. */
  isFor?(): PictureFor
  /** For something in a bag: the pictures begin with a row of what one can carry. */
  readonly isCarried?: boolean
  /** Whether what it is for has that picture in the game already; left out where a pick is stored at once. */
  isStored?(picture: Picture): boolean
  /** Only to be seen: another one is chosen elsewhere. */
  readonly isFixed?: boolean
  /** Whether it shows the picture of something else for now, which nobody draws on here. */
  isBorrowed?(): boolean
  /** One more button of the host, before the arrow that ends the row. */
  readonly extra?: Gtk.Widget
  /** Full view also names the sprite's number. */
  readonly fullView: boolean
  onPick(pick: Picture, sheet: GdkSpriteSetResource): void
}

export interface PictureRow {
  readonly row: Adw.ActionRow
  /** `note` stands in place of the name of the set, `comes` in place of a picture that is brought along later. */
  show(data: ComponentData, note?: string, comes?: Gdk.Paintable): void
}

/** What a row goes by whose picture nobody can see any more, for `revealNamed`. */
export const GONE_PICTURE_NAME = 'gone-picture'

/** "Picture": what the thing looks like, and on a tap every picture to choose from. */
export function pictureRow(options: PictureRowOptions): PictureRow {
  let data: ComponentData = { type: '' }
  let note: string | undefined
  let comes: Gdk.Paintable | undefined
  const preview = new Gtk.Image({ pixelSize: PREVIEW_PX, valign: Gtk.Align.CENTER })
  const mayChange = !options.isFixed
  const row = new Adw.ActionRow({ title: _('Picture'), activatable: mayChange, useMarkup: false, subtitleLines: 0 })
  row.add_prefix(preview)
  const pencil = new Gtk.Button({
    iconName: 'pencil-symbolic',
    tooltipText: _('Draw on this picture'),
    valign: Gtk.Align.CENTER,
    visible: false,
    cssClasses: ['flat'],
  })
  row.add_suffix(pencil)
  if (options.extra) row.add_suffix(options.extra)
  if (mayChange) row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))

  const setId = () => {
    const id = data[options.setKey]
    return typeof id === 'string' ? id : ''
  }

  let shownPicture: Picture | null = null

  const draw = async () => {
    const shown = data
    const id = setId()
    const sets: readonly PictureSetChoice[] = options.refOptions().appearances ?? options.refOptions().spriteSets ?? []
    const set = sets.find((s) => s.value === id)
    const listed = set?.group ?? set?.label
    if (note) row.set_subtitle(note)
    else if (!id) row.set_subtitle(_('Not chosen yet'))
    else if (listed) row.set_subtitle(listed)
    const sheet = id ? await options.refOptions().pictureSheet?.(id) : null
    if (shown !== data) return
    // One brought in a moment ago is not in a list from before.
    const name = listed ?? sheet?.data.name
    // Translators: %s is the id of a set of pictures the project no longer has.
    if (!note && id && !listed) row.set_subtitle(name ?? _('Missing pictures: %s').replace('%s', () => id))
    const spriteId = sheet ? shownSpriteId(data, sheet.data) : 0
    const sprite = sheet?.getSprite(spriteId)
    const { drawOnPicture } = options.refOptions()
    const mayDraw = mayChange && !options.isBorrowed?.()
    pencil.set_visible(mayDraw && !!sheet && !!sprite && !!drawOnPicture?.fits(sheet.data))
    row.set_name(id && !note && !sprite ? GONE_PICTURE_NAME : '')
    shownPicture = sprite ? { spriteSetId: id, spriteId } : null
    if (sprite) preview.set_from_paintable(sprite.createPaintable({ keepAspectRatio: true }))
    else if (comes) preview.set_from_paintable(comes)
    else preview.set_from_icon_name('image-x-generic-symbolic')
    if (!note && name && sheet && options.fullView) {
      // Translators: %1$s is the name of a set of pictures, %2$s the number of one picture in it.
      row.set_subtitle(fillPlaceholders(_('%1$s · number %2$s'), name, spriteId))
    }
  }

  const drawOn = (parent: Gtk.Widget, picture: Picture) => {
    const place = { isStored: options.isStored?.(picture) ?? true, onCopied: options.onPick }
    options.refOptions().drawOnPicture?.open(parent, picture, { place, onClosed: () => void draw() })
  }
  signalsOf(row).connect(pencil, 'clicked', () => {
    if (shownPicture) drawOn(row, shownPicture)
  })
  signalsOf(row).connect(row, 'activated', () => {
    if (!mayChange) return
    const refOptions = options.refOptions()
    const { drawOnPicture } = refOptions
    void presentPicturePicker(row, {
      sets: refOptions.appearances ?? refOptions.spriteSets ?? [],
      load: (id) => refOptions.pictureSheet?.(id) ?? Promise.resolve(null),
      searched: refOptions.searchedPictures,
      current: { setId: setId(), data },
      isFor: options.isFor?.() ?? 'thing',
      isCarried: options.isCarried,
      importPicture: refOptions.importPicture,
      drawPicture: refOptions.drawPicture,
      drawOnPicture: drawOnPicture && {
        fits: (sheet) => drawOnPicture.fits(sheet),
        open: (parent, picture) => drawOn(parent, picture),
      },
      onPick: options.onPick,
    })
  })

  return {
    row,
    show(next, nextNote, nextComes) {
      data = next
      note = nextNote
      comes = nextComes
      void draw()
    },
  }
}
