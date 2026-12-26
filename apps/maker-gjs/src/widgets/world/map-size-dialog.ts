import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { boundsAfter, type MapBounds, NO_CHANGE, type SideChange, sideLimits } from '@pixelrpg/engine'
import { calmNumberRow, enterPressesBlue, type MapPreview, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'
import type { CutBlock, CutLoss } from '../../services/map-size.ts'
import { sizeText } from './map-dialogs.ts'
import { MapSizePicture } from './map-size-picture.ts'

export interface MapSizeQuestion {
  name: string
  map: MapBounds
  preview: MapPreview
  /** The numbers to begin with. */
  change?: SideChange
  check: (bounds: MapBounds) => { loss: CutLoss; block: CutBlock | null }
}

/** What the person agreed to. */
export interface MapSizeAnswer {
  change: SideChange
  loss: CutLoss
}

/** `3 things go · 40 painted tiles go`, or nothing when nothing does. */
export function lossText({ things, tiles, zones }: CutLoss): string {
  const parts = [
    [things, ngettext('%d thing goes', '%d things go', things)],
    [tiles, ngettext('%d painted tile goes', '%d painted tiles go', tiles)],
    [zones, ngettext('%d zone gets smaller', '%d zones get smaller', zones)],
  ] as const
  return parts
    .filter(([count]) => count > 0)
    .map(([count, text]) => text.replace('%d', String(count)))
    .join(' · ')
}

export function blockText(block: CutBlock): string {
  if (block.kind === 'start') return _('The hero starts there. Move the start first.')
  if (block.from === null) return _('Something in your game brings the hero there. Change that first.')
  return _('A door on “%s” leads there. Let it lead somewhere else first.').replace('%s', () => block.from ?? '')
}

/**
 * Ask for more room or less on each side of a map. It shows the map with what
 * comes and goes, and says what would be lost; a cut that would leave the hero
 * outside cannot be agreed to.
 */
export function presentMapSizeDialog(
  parent: Gtk.Widget,
  { name, map, preview, change = NO_CHANGE, check }: MapSizeQuestion,
  onAgreed: (answer: MapSizeAnswer) => void,
): void {
  const dialog = enterPressesBlue(new Adw.AlertDialog({ heading: _('Size of “%s”').replace('%s', () => name) }))
  const hint = _('Give the map more tiles on a side. A number below 0 takes some away.')
  const picture = new MapSizePicture(map, preview)
  picture.widget.update_property([Gtk.AccessibleProperty.LABEL], [hint])
  const size = new Gtk.Label({ cssClasses: ['heading', 'numeric'], marginTop: 6 })
  // Always as high as its longest text: the numbers must not move away under a finger that taps again.
  const words = new Gtk.Label({
    wrap: true,
    justify: Gtk.Justification.CENTER,
    heightRequest: 54,
    yalign: 0,
    maxWidthChars: 34,
  })

  const sides = {
    top: sideRow(_('Above')),
    bottom: sideRow(_('Below')),
    left: sideRow(_('Left')),
    right: sideRow(_('Right')),
  }
  const group = new Adw.PreferencesGroup()
  for (const [side, row] of Object.entries(sides)) {
    group.add(row)
    row.set_value(change[side as keyof SideChange])
  }
  const chosen = (): SideChange => ({
    top: numberIn(sides.top),
    bottom: numberIn(sides.bottom),
    left: numberIn(sides.left),
    right: numberIn(sides.right),
  })

  let loss = { things: 0, tiles: 0, zones: 0 }
  const refresh = () => {
    const now = chosen()
    limit(sides.top, map.rows, now.bottom)
    limit(sides.bottom, map.rows, now.top)
    limit(sides.left, map.columns, now.right)
    limit(sides.right, map.columns, now.left)
    const next = boundsAfter(map, now)
    const checked = check(next)
    loss = checked.loss
    picture.show(next)
    const isChanged = Object.values(now).some((tiles) => tiles !== 0)
    size.set_label(isChanged ? `${sizeText(map)} → ${sizeText(next)}` : sizeText(map))
    const lost = lossText(loss)
    words.set_label(checked.block ? blockText(checked.block) : lost || hint)
    words.set_css_classes(checked.block ? ['error'] : lost ? ['warning'] : [])
    dialog.set_response_enabled('change', isChanged && !checked.block)
    dialog.set_response_appearance(
      'change',
      lost ? Adw.ResponseAppearance.DESTRUCTIVE : Adw.ResponseAppearance.SUGGESTED,
    )
  }

  const body = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, widthRequest: 264 })
  for (const part of [words, picture.widget, size, group]) body.append(part)
  dialog.set_extra_child(body)
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('change', _('Change'))
  dialog.set_default_response('change')
  dialog.set_close_response('cancel')
  refresh()
  for (const row of Object.values(sides)) {
    signalsOf(row).connect(row, 'notify::value', refresh)
    signalsOf(row).connect(row, 'changed', refresh)
  }
  dialog.connect('response', (_dialog: Adw.AlertDialog, response: string) => {
    if (response === 'change') onAgreed({ change: chosen(), loss })
  })
  // Not into the first number: on a phone that would bring up the keyboard over the picture.
  dialog.set_focus(picture.widget)
  dialog.present(parent)
}

/**
 * What stands in the row, also while it is typed. GTK takes that over only when
 * the row is left, so a press on the button would be the first to say what goes.
 */
function numberIn(row: Adw.SpinRow): number {
  const typed = row.get_text().trim()
  if (!/^-?\d+$/.test(typed)) return Math.round(row.get_value())
  const { lower, upper } = row.get_adjustment()
  return Math.min(Math.max(Number(typed), lower), upper)
}

function sideRow(title: string): Adw.SpinRow {
  return calmNumberRow(
    new Adw.SpinRow({
      title,
      adjustment: new Gtk.Adjustment({ lower: -511, upper: 511, stepIncrement: 1, pageIncrement: 10 }),
    }),
  )
}

/** The most and the least this side can have, with what the opposite one has now. */
function limit(row: Adw.SpinRow, length: number, other: number): void {
  const { lower, upper } = sideLimits(length, other)
  const adjustment = row.get_adjustment()
  if (adjustment.get_lower() !== lower) adjustment.set_lower(lower)
  if (adjustment.get_upper() !== upper) adjustment.set_upper(upper)
}
