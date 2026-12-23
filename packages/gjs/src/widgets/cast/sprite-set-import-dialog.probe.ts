import Adw from '@girs/adw-1'
import type { SpriteSetKind } from '@pixelrpg/engine'

import { SpriteSetImportDialog } from './sprite-set-import-dialog.ts'

interface Inside {
  _loadImage(path: string): void
  _width_row: Adw.SpinRow
  _height_row: Adw.SpinRow
  _spacing_row: Adw.SpinRow
  _margin_row: Adw.SpinRow
  _collider_h_row: Adw.SpinRow
}

/** Load `paths` one after another into one dialog and read its fields after each. */
export function runImport(
  kind: SpriteSetKind,
  paths: readonly string[],
  typedWidth?: number,
): Array<{ slicing: number[]; colliderHeight: number }> {
  Adw.init()
  const dialog = new SpriteSetImportDialog()
  dialog.kind = kind
  // `map` wires the fields; the picture comes past the native file chooser.
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  if (typedWidth !== undefined) inside._width_row.set_value(typedWidth)
  const seen = paths.map((path) => {
    inside._loadImage(path)
    const rows = [inside._width_row, inside._height_row, inside._spacing_row, inside._margin_row]
    return { slicing: rows.map((row) => row.get_value()), colliderHeight: inside._collider_h_row.get_value() }
  })
  dialog.vfunc_unmap()
  return seen
}
