import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation, SpriteSetKind } from '@pixelrpg/engine'

import { SpriteSetImportDialog, type SpriteSetImportResult } from './sprite-set-import-dialog.ts'

interface Inside {
  _loadImage(path: string): void
  _width_row: Adw.SpinRow
  _height_row: Adw.SpinRow
  _spacing_row: Adw.SpinRow
  _margin_row: Adw.SpinRow
  _collider_h_row: Adw.SpinRow
  _hand_row: Adw.ExpanderRow
  _turn_button: Gtk.Button
  _buildResult(): SpriteSetImportResult | null
}

/** Load `paths` one after another into one dialog and read its fields after each. */
export function runImport(
  kind: SpriteSetKind,
  paths: readonly string[],
  typedWidth?: number,
): Array<{ slicing: number[]; colliderHeight: number; byHandOpen: boolean }> {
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
    return {
      slicing: rows.map((row) => row.get_value()),
      colliderHeight: inside._collider_h_row.get_value(),
      byHandOpen: inside._hand_row.get_expanded(),
    }
  })
  dialog.vfunc_unmap()
  return seen
}

/** What "Import" hands out for a figure, after "It looks the wrong way" was pressed `turns` times. */
export function importFigure(path: string, turns = 0): CharacterAnimation[] {
  Adw.init()
  const dialog = new SpriteSetImportDialog()
  dialog.kind = 'character'
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  inside._loadImage(path)
  for (let i = 0; i < turns; i++) inside._turn_button.emit('clicked')
  const animations = inside._buildResult()?.data.characterAnimations ?? []
  dialog.vfunc_unmap()
  return animations
}
