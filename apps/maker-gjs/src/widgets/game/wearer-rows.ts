import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { WornSheet } from '@pixelrpg/engine'
import { type ComponentRefOptions, discard, DRAWN_SIDES, fillOnceOpen, signalsOf, standingFrom } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { type Wardrobe, type Wearer, type WearerLine, wearerLines, wornBy } from '../../services/clothes.ts'
import { pickerDialog, pickerRow } from './game-dialogs.ts'

/** Twice the size of our figures, so three of them and a name fit on a phone. */
const VIEW_PX = 32
const CHOICE_PX = 48

export interface WearerRows {
  readonly widget: Adw.PreferencesGroup
  /** Show the figures with what the form holds now. `isHat`: without a picture of its own its small one is seen. */
  show(sheets: readonly WornSheet[], isHat: boolean): void
}

export interface WearerRowsOptions {
  readonly wardrobe: () => Wardrobe
  readonly refOptions: () => Pick<ComponentRefOptions, 'pictureSheet'>
  onChange(sheets: readonly WornSheet[]): void
}

/**
 * How clothes look on the figures of the game, and where one chooses what is seen: a picture counts
 * for the figure it was drawn for, and anybody else gets it only when somebody says so.
 */
export function wearerRows({ wardrobe, refOptions, onChange }: WearerRowsOptions): WearerRows {
  const widget = new Adw.PreferencesGroup({ title: _('Seen on the figures') })
  let rows: Gtk.Widget[] = []
  const rowOf = new Map<string, Gtk.Widget>()
  let shown = ''
  let sheets: readonly WornSheet[] = []
  let isAlsoOpen = false

  const views = (figure: string, spriteSetId: string | null, px: number): Gtk.Box => {
    const box = new Gtk.Box({ spacing: 2, valign: Gtk.Align.CENTER, marginTop: 6, marginBottom: 6 })
    const { pictureSheet } = refOptions()
    const image = () => new Gtk.Image({ pixelSize: px, accessibleRole: Gtk.AccessibleRole.PRESENTATION })
    const drawn = [figure, spriteSetId].map((sheet) => {
      const images = DRAWN_SIDES.map(image)
      if (sheet) void drawSides(images, sheet, pictureSheet)
      return images
    })
    DRAWN_SIDES.forEach((_side, i) => {
      const both = new Gtk.Overlay({ child: drawn[0][i] })
      both.add_overlay(drawn[1][i])
      box.append(both)
    })
    return box
  }
  const wear = (figure: string, spriteSetId: string | null): void => {
    onChange(wornBy(sheets, figure, spriteSetId))
    // The row that was pressed is gone; without a mouse one would begin at the top again.
    rowOf.get(figure)?.grab_focus()
  }

  const choose = ({ figure, name }: Wearer): void => {
    const group = new Adw.PreferencesGroup({ title: name })
    const title = _('Choose a picture')
    const { dialog, search } = pickerDialog(title, group)
    const now = sheets.find((sheet) => sheet.figure === figure)?.spriteSetId
    const found = wardrobe()
      .fitting(figure)
      .map(({ id, name: text }) => {
        const row = pickerRow(text, id === now)
        row.add_prefix(views(figure, id, CHOICE_PX))
        signalsOf(row).connect(row, 'activated', () => {
          dialog.close()
          wear(figure, id)
        })
        group.add(row)
        return { row, text }
      })
    search(found, widget)
    dialog.present(widget)
  }

  const ownRow = (line: WearerLine): Gtk.Widget => {
    const row = new Adw.ActionRow({ title: line.name, useMarkup: false, activatable: line.canChoose })
    rowOf.set(line.figure, row)
    row.add_prefix(views(line.figure, line.spriteSetId, VIEW_PX))
    if (line.spriteSetId) row.add_suffix(takeOffButton(line, () => wear(line.figure, null)))
    else
      row.set_subtitle(line.canChoose ? _('Choose a picture') : _('There are no clothes of this size in the game yet.'))
    if (line.canChoose) {
      row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
      signalsOf(row).connect(row, 'activated', () => choose(line))
    }
    return row
  }

  const alsoRow = (others: readonly (Wearer & { readonly spriteSetId: string })[]): Gtk.Widget => {
    // The names of so many would be cut off; they are in the open row.
    const row = new Adw.ExpanderRow({
      title: _('Wear it too'),
      subtitle: ngettext('%d more figure', '%d more figures', others.length).replace('%d', String(others.length)),
      useMarkup: false,
      expanded: isAlsoOpen,
    })
    signalsOf(row).connect(row, 'notify::expanded', () => {
      isAlsoOpen = row.get_expanded()
    })
    // In a game with many figures their pictures are most of the form.
    fillOnceOpen(row, () => {
      for (const { figure, name, spriteSetId } of others) {
        const other = new Adw.ActionRow({ title: name, useMarkup: false, activatable: true })
        rowOf.set(figure, other)
        other.add_prefix(views(figure, spriteSetId, VIEW_PX))
        other.add_suffix(new Gtk.Image({ iconName: 'list-add-symbolic' }))
        signalsOf(other).connect(other, 'activated', () => wear(figure, spriteSetId))
        row.add_row(other)
      }
    })
    return row
  }

  return {
    widget,
    show: (next, isHat) => {
      sheets = next
      const { own, alsoFor } = wearerLines(wardrobe(), sheets)
      const key = JSON.stringify([own, alsoFor, isHat])
      if (key === shown) return
      shown = key
      for (const row of rows) discard(widget, row)
      rowOf.clear()
      rows = [...own.map(ownRow), ...(alsoFor.length > 0 ? [alsoRow(alsoFor)] : [])]
      for (const row of rows) widget.add(row)
      const isBare = own.every(({ spriteSetId }) => !spriteSetId)
      const bare = isHat ? _('Its small picture sits on the head until you choose one.') : _('Nobody sees this yet.')
      widget.set_description(isBare ? bare : null)
    },
  }
}

function takeOffButton({ name }: Wearer, press: () => void): Gtk.Button {
  const button = new Gtk.Button({
    iconName: 'user-trash-symbolic',
    tooltipText: _('Take the picture away from: %s').replace('%s', name),
    valign: Gtk.Align.CENTER,
  })
  button.add_css_class('flat')
  signalsOf(button).connect(button, 'clicked', press)
  return button
}

async function drawSides(
  images: readonly Gtk.Image[],
  spriteSetId: string,
  pictureSheet: ComponentRefOptions['pictureSheet'],
): Promise<void> {
  const sheet = (await pictureSheet?.(spriteSetId)) ?? null
  for (const [i, side] of DRAWN_SIDES.entries()) images[i].set_from_paintable(standingFrom(sheet, side))
}
