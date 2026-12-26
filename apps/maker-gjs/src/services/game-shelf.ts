import type Gtk from '@girs/gtk-4.0'
import { confirmDestructive } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import { fileExists } from './file-io.ts'
import { binnedAs, type BinnedGame, binnedGames, takeOutOfBin } from './game-bin.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { forgetFirstSteps, loadFirstSteps, saveFirstSteps } from './first-steps-store.ts'
import { type EarlierDay, EarlierDays } from './earlier-days.ts'
import {
  binGame,
  copyGame,
  documentsDir,
  fileIdentity,
  gameCopyName,
  isOwnGame,
  readGameFacts,
  tornGameFacts,
} from './own-game-files.ts'
import { duplicateMapName } from './project-store-maps.ts'
import {
  forgetRecent,
  loadRecentProjects,
  type RecentProject,
  recordRecentProject,
  restoreRecent,
} from './recent-projects.ts'

export interface GameShelfContext {
  getWindow(): Gtk.Widget
  /** A sentence that names something: in full, on a phone too. */
  showNotice(message: string): void
  /** The same with an Undo, for as long as nobody goes elsewhere. */
  showDeleted(message: string, offer: UndoOffer): void
  /** The list of games changed. */
  refresh(): void
}

/** What the shelf works on; a spec brings its own. */
const PARTS = {
  documents: documentsDir,
  bin: (projectPath: string): boolean => binGame(projectPath),
  binned: binnedGames,
  confirm: confirmDestructive,
  games: loadRecentProjects as () => readonly RecentProject[],
  record: recordRecentProject,
  restore: restoreRecent,
  forget: forgetRecent,
  exists: fileExists,
  days: new EarlierDays() as Pick<EarlierDays, 'writeTo' | 'forgetting'>,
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
    this.putOnShelf(path, copy, name, game)
    this.ctx.showNotice(_('The copy is called “%s”').replace('%s', () => name))
  }

  /**
   * Make a game of its own of how the one at `path` was on `day`, called after
   * it and `date`. Answers its project file, `null` when that failed.
   */
  copyDay(path: string, day: EarlierDay, date: string): string | null {
    const games = this.parts.games()
    const game = games.find((recent) => recent.path === path)
    const original = game?.name || (readGameFacts(path) ?? tornGameFacts(path))?.name || _('Game without a name')
    // Translators: the name of a copy. First the name of a game, then a day: “My game from 25 December”.
    const [before, between = '', after = ''] = _('%s from %s').split('%s')
    const name = duplicateMapName(
      original,
      games.map((recent) => recent.name),
      `${before}%s${between}${date}${after}`,
    )
    const copy = copyGame(path, this.parts.documents(), name, (to) => this.parts.days.writeTo(path, day, to))
    if (copy) this.putOnShelf(path, copy, name, { caption: game?.caption ?? '', sceneCount: day.mapCount })
    else this.ctx.showNotice(_('That day could not be opened. Try another one.'))
    return copy
  }

  private putOnShelf(
    path: string,
    copy: string,
    name: string,
    { caption, sceneCount }: Pick<RecentProject, 'caption' | 'sceneCount'>,
  ): void {
    // The same person goes on in it: what they have learned is not asked again.
    const learned = loadFirstSteps(path)
    if (learned) saveFirstSteps(copy, learned)
    this.parts.record({ path: copy, name, caption, sceneCount })
    this.ctx.refresh()
  }

  async delete(path: string): Promise<void> {
    const games = this.parts.games()
    const place = games.findIndex((recent) => recent.path === path)
    const game = games[place]
    if (!game || !isOwnGame(path, this.parts.documents())) return
    const sure = await this.parts.confirm(this.ctx.getWindow(), {
      heading: _('Delete game?'),
      body: _('“%s” goes to the bin. Until somebody empties it, you can bring the game back.').replace(
        '%s',
        () => game.name,
      ),
    })
    if (!sure) return
    const identity = fileIdentity(path)
    const learned = loadFirstSteps(path)
    if (!this.parts.bin(path)) {
      this.ctx.showNotice(_('The bin does not work here. “%s” is still there.').replace('%s', () => game.name))
      return
    }
    // The next new game may get the same folder, and starts with the first task.
    forgetFirstSteps(path)
    this.parts.forget(path)
    this.ctx.refresh()
    const words = _('“%s” is in the bin now').replace('%s', () => game.name)
    const binned = binnedAs(identity, this.deleted())
    // A computer can have a bin of another kind. Then there is only the way through it.
    if (!binned) {
      this.ctx.showNotice(words)
      return
    }
    this.ctx.showDeleted(words, {
      undo: () => {
        const back = this.takeOut(binned, game.name)
        if (back === null) return
        if (learned) saveFirstSteps(back, learned)
        this.parts.restore({ ...game, path: back }, place)
        this.ctx.refresh()
      },
      left: () => this.parts.exists(binned.path),
    })
  }

  /** The games in the bin of the computer, whoever put them there. */
  deleted(): BinnedGame[] {
    return this.parts.binned(this.parts.documents())
  }

  /** Bring a game back from the bin, to the top of the list. */
  bringBack(game: BinnedGame): void {
    const facts = readGameFacts(game.path) ?? tornGameFacts(game.path)
    const name = facts?.name || _('Game without a name')
    const back = this.takeOut(game, name)
    if (back !== null)
      this.parts.record({ path: back, name, caption: facts?.caption ?? '', sceneCount: facts?.sceneCount })
    this.ctx.refresh()
    if (back !== null) this.ctx.showNotice(_('“%s” is back').replace('%s', () => name))
  }

  private takeOut(game: BinnedGame, name: string): string | null {
    const back = takeOutOfBin(game)
    if (back === null) this.ctx.showNotice(_('“%s” could not be brought back').replace('%s', () => name))
    return back
  }

  /** Take a game off the list; its files stay where they are. Of one that is gone nothing is kept any more. */
  forget(path: string): void {
    if (!this.parts.exists(path)) this.parts.days.forgetting(path)()
    this.parts.forget(path)
    this.ctx.refresh()
  }
}
