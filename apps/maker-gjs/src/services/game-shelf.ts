import type Gtk from '@girs/gtk-4.0'
import { confirmDestructive } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import { forgetFirstSteps, loadFirstSteps, saveFirstSteps } from './first-steps-store.ts'
import { binGame, copyGame, documentsDir, gameCopyName, isOwnGame } from './own-game-files.ts'
import { forgetRecent, loadRecentProjects, type RecentProject, recordRecentProject } from './recent-projects.ts'

export interface GameShelfContext {
  getWindow(): Gtk.Widget
  /** A sentence that names something: in full, on a phone too. */
  showNotice(message: string): void
  /** The list of games changed. */
  refresh(): void
}

/** What the shelf works on; a spec brings its own. */
const PARTS = {
  documents: documentsDir,
  bin: (projectPath: string): boolean => binGame(projectPath),
  confirm: confirmDestructive,
  games: loadRecentProjects as () => readonly RecentProject[],
  record: recordRecentProject,
  forget: forgetRecent,
}

/** Copying, deleting and forgetting a game from the first screen, where none is open. */
export class GameShelf {
  private readonly parts: typeof PARTS

  constructor(
    private readonly ctx: GameShelfContext,
    parts: Partial<typeof PARTS> = {},
  ) {
    this.parts = { ...PARTS, ...parts }
  }

  copy(path: string): void {
    const games = this.parts.games()
    const game = games.find((recent) => recent.path === path)
    if (!game || !isOwnGame(path, this.parts.documents())) return
    const name = gameCopyName(
      game.name,
      games.map((recent) => recent.name),
      _('Copy of %s'),
    )
    const copy = copyGame(path, this.parts.documents(), name)
    if (!copy) {
      this.ctx.showNotice(_('“%s” could not be copied').replace('%s', () => game.name))
      return
    }
    // The same person goes on in it: what they have learned is not asked again.
    const learned = loadFirstSteps(path)
    if (learned) saveFirstSteps(copy, learned)
    this.parts.record({ path: copy, name, caption: game.caption, sceneCount: game.sceneCount })
    this.ctx.refresh()
    this.ctx.showNotice(_('The copy is called “%s”').replace('%s', () => name))
  }

  async delete(path: string): Promise<void> {
    const game = this.parts.games().find((recent) => recent.path === path)
    if (!game || !isOwnGame(path, this.parts.documents())) return
    const sure = await this.parts.confirm(this.ctx.getWindow(), {
      heading: _('Delete game?'),
      body: _('“%s” goes to the bin. You can get it back from there.').replace('%s', () => game.name),
    })
    if (!sure) return
    if (!this.parts.bin(path)) {
      this.ctx.showNotice(_('The bin does not work here. “%s” is still there.').replace('%s', () => game.name))
      return
    }
    // The next new game may get the same folder, and starts with the first task.
    forgetFirstSteps(path)
    this.parts.forget(path)
    this.ctx.refresh()
    this.ctx.showNotice(_('“%s” is in the bin now').replace('%s', () => game.name))
  }

  /** Take a game off the list; its files stay where they are. */
  forget(path: string): void {
    this.parts.forget(path)
    this.ctx.refresh()
  }
}
