import Gtk from '@girs/gtk-4.0'
import { MapPreview, type SignalScope } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { countAllGames, loadAllGames } from '../services/all-games.ts'
import type { EarlierDays } from '../services/earlier-days.ts'
import { GameShelf } from '../services/game-shelf.ts'
import { readGameFacts } from '../services/own-game-files.ts'
import type { ProjectLifecycle } from '../services/project-lifecycle.ts'
import { loadRecentProjects } from '../services/recent-projects.ts'
import { presentDeleted } from './deleted-parts-dialog.ts'
import { dateOf, presentEarlierDays } from './earlier-days-dialog.ts'
import { RecentProjectsDialog } from './recent-projects-dialog.ts'
import type { WelcomeView } from './welcome-view.ts'
import type { WindowToasts } from './window-toasts.ts'

export interface StartPageHost {
  readonly window: Gtk.Widget
  /** The page, which is there once the window is made. */
  view(): WelcomeView
  readonly projects: Pick<ProjectLifecycle, 'create' | 'load' | 'openFromDialog' | 'openTemplate'>
  readonly earlierDays: Pick<EarlierDays, 'list' | 'writeTo'>
  readonly toasts: Pick<WindowToasts, 'showDeleted' | 'showNotice' | 'somethingChanged'>
  /** The game at `path` was chosen; `open` unless a session goes on with it. */
  pick(path: string, open: () => void): void
  /** "New game" in the list of all games. */
  newGame(): void
}

/** The first screen: its list of games, what one does to a game there, and the dialogs that lead to others. */
export class StartPage {
  private readonly _shelf: GameShelf

  constructor(private readonly _host: StartPageHost) {
    const { toasts, window } = _host
    this._shelf = new GameShelf({
      getWindow: () => window,
      showNotice: (message) => void toasts.showNotice(message),
      showDeleted: (message, offer) => toasts.showDeleted(message, offer),
      refresh: () => {
        this.showGames()
        toasts.somethingChanged()
      },
    })
  }

  start(signals: SignalScope): void {
    const { projects } = this._host
    const view = this._host.view()
    signals.connect(view, 'create-project', () => void projects.create())
    signals.connect(view, 'open-project', () => projects.openFromDialog())
    signals.connect(view, 'template-selected', (_v: WelcomeView, templateId: string) => {
      void projects.openTemplate(templateId)
    })
    signals.connect(view, 'recent-selected', (_v: WelcomeView, path: string) => this._pick(path))
    signals.connect(view, 'game-copy', (_v: WelcomeView, path: string) => this._shelf.copy(path))
    signals.connect(view, 'game-delete', (_v: WelcomeView, path: string) => void this._shelf.delete(path))
    signals.connect(view, 'game-forget', (_v: WelcomeView, path: string) => this._shelf.forget(path))
    signals.connect(view, 'deleted-games', () => this._presentDeletedGames())
    signals.connect(view, 'game-earlier', (_v: WelcomeView, path: string) => this.presentEarlierDays(path))
    // Cheap enough to do each time the window is shown: a file that did not change is not read again.
    this.showGames()
  }

  /** What was opened last, and the way to all the others. */
  showGames(): void {
    this._host.view().setRecentProjects(loadRecentProjects(), countAllGames(), this._shelf.deleted().length > 0)
  }

  /** `win.open-recent-projects` — all games, from here and the primary menu. */
  presentAllGames(): void {
    const dialog = new RecentProjectsDialog()
    dialog.setRecentProjects(loadAllGames())
    dialog.connect('recent-selected', (_d: RecentProjectsDialog, path: string) => {
      dialog.close()
      this._pick(path)
    })
    dialog.connect('new-game', () => {
      dialog.close()
      this._host.newGame()
    })
    dialog.present(this._host.window)
  }

  /** The days on which a game was different. One is opened as a game of its own, never over this one. */
  presentEarlierDays(path: string, onLeft?: () => void): void {
    const { earlierDays, projects, window } = this._host
    presentEarlierDays(window, {
      days: earlierDays.list(path),
      writeTo: (day, folder) => earlierDays.writeTo(path, day, folder),
      onOpen: (day) => {
        const copy = this._shelf.copyDay(path, day, dateOf(day))
        if (copy) void projects.load(copy)
        else onLeft?.()
      },
      onLeft,
    })
  }

  private _pick(path: string): void {
    this._host.pick(path, () => void this._host.projects.load(path))
  }

  private _presentDeletedGames(): void {
    const entries = this._shelf.deleted().map((game) => {
      const picture = new MapPreview()
      picture.set_size_request(48, 32)
      picture.add_css_class('engine-canvas')
      picture.valign = Gtk.Align.CENTER
      void picture.loadProject(game.path).catch(() => {})
      return {
        name: readGameFacts(game.path)?.name || _('Game without a name'),
        deletedAt: game.deletedAt,
        picture,
        bringBack: () => this._shelf.bringBack(game),
      }
    })
    presentDeleted(
      this._host.window,
      _('Deleted games'),
      entries,
      _('These games are in the bin of your computer until somebody empties it.'),
    )
  }
}
