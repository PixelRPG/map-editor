import Gio from '@girs/gio-2.0'
import Gtk from '@girs/gtk-4.0'
import { quietTip } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { RecentProjectEntry } from '../services/recent-projects.ts'

/** What the first screen can do to a game without opening it. */
export interface GameMenuActions {
  onCopy(path: string): void
  onDelete(path: string): void
  onForget(path: string): void
  /** Show the days on which it was different. */
  onEarlier(path: string): void
}

/** A finger needs this much. */
const TOUCH_SIZE = 44

/**
 * The menu of one game on the first screen. A game in a folder somebody chose,
 * or a copy from a shared session, only leaves the list.
 */
export function buildGameMenuButton(recent: RecentProjectEntry, actions: GameMenuActions): Gtk.MenuButton {
  const entries: [string, string, (path: string) => void][] = recent.own
    ? [
        ['copy', _('Copy'), actions.onCopy],
        ['delete', _('Delete'), actions.onDelete],
      ]
    : [['forget', _('Remove from this list'), actions.onForget]]
  if (recent.earlier) entries.unshift(['earlier', _('How it used to be'), actions.onEarlier])
  const menu = new Gio.Menu()
  const group = new Gio.SimpleActionGroup()
  for (const [name, label, run] of entries) {
    const action = new Gio.SimpleAction({ name })
    action.connect('activate', () => run(recent.path))
    group.add_action(action)
    menu.append(label, `game.${name}`)
  }
  const button = new Gtk.MenuButton({
    iconName: 'view-more-symbolic',
    menuModel: menu,
    tooltipText: _('More options'),
    widthRequest: TOUCH_SIZE,
    heightRequest: TOUCH_SIZE,
    valign: Gtk.Align.CENTER,
  })
  quietTip(button)
  button.insert_action_group('game', group)
  return button
}
