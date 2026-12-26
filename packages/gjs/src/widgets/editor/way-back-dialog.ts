import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { BLOCK_MAX_DEPTH } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'

const DIALOG_WIDTH = 380

/**
 * Every list between the thing and the page somebody is on, the outermost
 * first, each with its number: how deep one is, and one tap back to any of
 * them. `levels[0]` is the thing itself, the last one is where they are.
 */
export function presentWayBackDialog(
  parent: Gtk.Widget,
  levels: readonly string[],
  onGoTo: (depth: number) => void,
): Adw.Dialog {
  const dialog = new Adw.Dialog({ title: _('Go back to'), contentWidth: DIALOG_WIDTH })
  const deepest = levels.length - 1
  const group = new Adw.PreferencesGroup({
    // Translators: lists of actions inside each other; %1$s is the number of the one somebody is in, %2$s the highest there can be.
    description: _('This is list %1$s. They go down to number %2$s.')
      .replace('%1$s', String(deepest))
      .replace('%2$s', String(BLOCK_MAX_DEPTH)),
  })
  levels.forEach((title, depth) => {
    const isHere = depth === deepest
    const row = new Adw.ActionRow({ title, titleLines: 2, useMarkup: false, activatable: !isHere })
    const number = depth === 0 ? '' : String(depth)
    row.add_prefix(new Gtk.Label({ label: number, widthChars: 2, cssClasses: ['dim-label', 'numeric'] }))
    if (isHere) row.set_subtitle(_('You are here'))
    else row.add_suffix(new Gtk.Image({ iconName: 'go-previous-symbolic', cssClasses: ['dim-label'] }))
    signalsOf(row).connect(row, 'activated', () => {
      dialog.close()
      onGoTo(depth)
    })
    group.add(row)
  })
  const page = new Adw.PreferencesPage()
  page.add(group)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  dialog.set_child(view)
  discardWhenClosed(dialog).present(parent)
  return dialog
}
