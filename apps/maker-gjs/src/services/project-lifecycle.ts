import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { ProjectFileError } from '@pixelrpg/engine'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'
import { GameHolds } from './game-holds.ts'
import { chooseProjectFile, type WayOut } from './project-dialogs.ts'
import { putLeftOversAway } from './left-over-files.ts'
import { type LoadedProject, loadProjectAsAtlas, gameName } from './project-loader.ts'
import { nextFreeGameDir } from './new-game-folder.ts'
import { nameNewGame } from './new-game-names.ts'
import { findOwnCopy, makeOwnCopy, speakFirst, speakOneLanguage } from './own-copy.ts'
import { documentsDir as defaultDocumentsDir, captionOf } from './own-game-files.ts'
import { hasProjectFile, scaffoldProjectFrom } from './project-scaffold.ts'
import { recordRecentProject } from './recent-projects.ts'
import { findBlankTemplate, findTemplateById, type ProjectTemplate } from './templates.ts'

/** What became of a request to open a game. `stayed`: the one that was open is, for the person kept it, somebody writes to the new one, or another one was asked for since. */
export type LoadOutcome = 'opened' | 'failed' | 'stayed'

/** What opening and closing a project needs from the window. */
export interface ProjectLifecycleContext {
  /** Write what is unsaved, and say what could not be written; `null` when all is. */
  saveOrTell(): string | null
  /** Ask whether the open game may go without what {@link saveOrTell} named. */
  askToLeave(lost: string, way: WayOut): Promise<boolean>
  /** Modal parent for the file pickers. */
  getWindow(): Gtk.Window
  /** Returns how to take the toast down again. */
  showToast(message: string): () => void
  /** A sentence that names something: in full, on a phone too. */
  showNotice(message: string): void
  /** A toast with a "Start fresh" button; returns how to take it down again. */
  offerStartFresh(message: string, startFresh: () => void): () => void
  /**
   * Say `message` of a game that did not open, with the way to its earlier days; `false` when it has none.
   * `onLeft` runs when somebody goes away without opening one.
   */
  offerEarlier(message: string, projectPath: string, onLeft?: () => void): boolean
  /** Hand the project (or `null`) to the store — the single owner of it. */
  setProject(project: LoadedProject | null): void
  /** Adopt the project into the views: names, atlas world, scene index. */
  adoptProject(project: LoadedProject): void
  /** Drop per-project view state that must not leak into the next project. */
  resetViews(): void
  /** `win.share-session` availability follows "a project is open". */
  setShareEnabled(enabled: boolean): void
  showAtlas(): void
  /** Show a map in the editor, ready to paint. */
  openMap(mapId: string): void
  /**
   * The first tasks of the project just adopted, if this person has some
   * left. Opens the map they are on and answers whether it did. `null`: a
   * shared project, where the sign and the chest are somebody else's.
   */
  openFirstSteps(projectPath: string | null): boolean
  showWelcome(): void
  /** End the run that is on and put the engine away: both are of the game that goes. */
  endRun(): void
  /** Whether friends play from their devices in a run of the open game. */
  areFriendsIn(): boolean
  /** Ask whether their game may end. */
  askForFriends(way: WayOut): Promise<boolean>
  /** Leave any live host/join session. */
  leaveSession(): Promise<void>
  /** Detach the collab sink from the project store. */
  detachCollab(): void
}

interface LoadOptions {
  openStartMap?: boolean
  quietFailure?: boolean
  /** The failure was one file of the game. */
  onBrokenFile?: (file: string) => void
  shared?: boolean
}

/** Opening, creating, scaffolding and closing the active project. */
export class ProjectLifecycle {
  /** Takes down the "Start fresh" offer: it belongs to the project it came with. */
  private withdrawOffer: (() => void) | null = null
  /** What the person said may be lost, for as long as that way out takes. */
  private givenUp: string | null = null
  /** They said that the game of their friends may end, for as long. */
  private friendsMayEnd = false
  /** Lets other programs write to the open game again. */
  private letGo: (() => void) | null = null
  /** Counts the games asked for: only the last one opens. */
  private turn = 0

  constructor(
    private readonly ctx: ProjectLifecycleContext,
    private readonly documentsDir: () => string = defaultDocumentsDir,
    private readonly locale: () => string = uiLanguage,
    private readonly remember: typeof recordRecentProject = recordRecentProject,
    private readonly holds: Pick<GameHolds, 'open'> = new GameHolds(),
  ) {}

  /**
   * The one way out of the open game. Runs `then` when nothing would be lost and
   * no friends play in it, or the person goes on all the same, else answers
   * `'stayed'` with everything as it was. May be nested: one answer counts for
   * the whole way, and only something else that could not be saved asks again.
   */
  async leave<T>(way: WayOut, then: () => Promise<T>): Promise<T | 'stayed'> {
    if (!(await this.mayGo(way))) return 'stayed'
    try {
      return await then()
    } finally {
      this.givenUp = null
      this.friendsMayEnd = false
    }
  }

  private async mayGo(way: WayOut): Promise<boolean> {
    const lost = this.ctx.saveOrTell()
    if (lost !== null && lost !== this.givenUp) {
      if (!(await this.ctx.askToLeave(lost, way))) return false
      this.givenUp = lost
    }
    if (this.friendsMayEnd || !this.ctx.areFriendsIn()) return true
    this.friendsMayEnd = await this.ctx.askForFriends(way)
    return this.friendsMayEnd
  }

  /** "Open Project" → real file picker. */
  openFromDialog(): void {
    chooseProjectFile(this.ctx.getWindow(), (path) => void this.load(path))
  }

  /**
   * "New game" → scaffold a fresh copy of the blank starter into its own
   * folder under Documents/PixelRPG, then open it: no dialog, so a child
   * is one tap from the map. Opening the template in place would silently
   * overwrite the repo's `games/blank-starter` files.
   */
  async create(): Promise<void> {
    if (!findBlankTemplate()) {
      this.ctx.showToast(_('No blank template available'))
      return
    }
    const exists = (path: string) => GLib.file_test(path, GLib.FileTest.EXISTS)
    await this.createIn(nextFreeGameDir(this.documentsDir(), _('New game'), exists))
  }

  /** Scaffold the new game into `dir` and open its start map (also the folder-less Control path). */
  async createIn(dir: string): Promise<void> {
    // Before anything is written: who stays gets no folder.
    await this.leave('other-game', () => this.scaffoldAndLoad(dir))
  }

  private async scaffoldAndLoad(dir: string): Promise<void> {
    const blank = findBlankTemplate()
    if (!blank) {
      this.ctx.showToast(_('No blank template available'))
      return
    }
    if (hasProjectFile(dir)) {
      this.ctx.showToast(_('That folder already contains a project.'))
      return
    }
    if (!scaffoldProjectFrom(GLib.path_get_dirname(blank.projectPath), dir)) {
      this.ctx.showToast(_('Could not create the project.'))
      return
    }
    speakOneLanguage(dir, this.locale())
    nameNewGame(dir)
    await this.load(GLib.build_filenamev([dir, 'game-project.json']), { openStartMap: true })
  }

  /**
   * A template card of the welcome view. The shipped files are never
   * opened in place: the first time they are copied into the documents
   * folder, later the copy opens, with the way back to a new one.
   */
  async openTemplate(templateId: string): Promise<void> {
    const template = findTemplateById(templateId)
    if (!template) {
      this.ctx.showToast(_('Template not found'))
      return
    }
    await this.leave('other-game', () => this.openOwnCopy(template))
  }

  private async openOwnCopy(template: ProjectTemplate): Promise<void> {
    // The untranslated name: the same copy must be found in every language.
    const copy = findOwnCopy(this.documentsDir(), template.name)
    if (!copy) {
      await this.openFreshCopy(template)
      return
    }
    let broken: string | null = null
    const outcome = await this.load(GLib.build_filenamev([copy, 'game-project.json']), {
      quietFailure: true,
      onBrokenFile: (file) => {
        broken = file
      },
    })
    if (outcome === 'stayed') return
    const failure = broken
      ? _('Your copy did not open: “%s” is broken or missing').replace('%s', () => broken ?? '')
      : _('Your copy did not open')
    const offerFresh = () => {
      this.withdrawOffer = this.ctx.offerStartFresh(
        outcome === 'opened' ? _('This is your copy') : failure,
        () => void this.leave('other-game', () => this.openFreshCopy(template)),
      )
    }
    // One offer at a time. An earlier day keeps what was built, so it comes first.
    const projectPath = GLib.build_filenamev([copy, 'game-project.json'])
    if (outcome === 'failed' && this.ctx.offerEarlier(failure, projectPath, offerFresh)) return
    offerFresh()
  }

  private async openFreshCopy(template: ProjectTemplate): Promise<void> {
    const source = GLib.path_get_dirname(template.projectPath)
    const dir = makeOwnCopy(source, this.documentsDir(), template.name)
    if (!dir) {
      this.ctx.showToast(_('Could not make your copy.'))
      return
    }
    speakFirst(dir, this.locale())
    await this.load(GLib.build_filenamev([dir, 'game-project.json']))
  }

  /**
   * `openStartMap` lands straight in the editor on the project's start
   * map (a new game); otherwise on the World overview. `quietFailure`
   * leaves it to the caller to say that it did not open.
   */
  async load(projectPath: string, options: LoadOptions = {}): Promise<LoadOutcome> {
    return this.leave('other-game', () => this.replaceWith(projectPath, options))
  }

  private async replaceWith(projectPath: string, options: LoadOptions): Promise<LoadOutcome> {
    this.withdrawOffer?.()
    this.withdrawOffer = null
    const loaded = this.ctx.showToast(_('Loading project…'))
    const turn = ++this.turn
    let letGo: (() => void) | null = null
    try {
      // Before it is read: what somebody writes after that would be lost with our next save.
      letGo = await this.holds.open(projectPath)
      if (!letGo) {
        this.ctx.showNotice(_('An assistant is changing this game just now. Try again in a moment.'))
        return 'stayed'
      }
      const project = await loadProjectAsAtlas(projectPath)
      // Waiting can take seconds, and what somebody chose since then is what they want.
      if (turn !== this.turn) return 'stayed'
      // Again for edits made while it loaded: from here on the old project is gone.
      if (!(await this.mayGo('other-game'))) return 'stayed'
      // What is shared is the game that was open until now.
      if (!options.shared) {
        void this.ctx.leaveSession()
        // Before anything can be edited: what is on disk is then all there is.
        putLeftOversAway(GLib.path_get_dirname(projectPath))
      }
      this.ctx.endRun()
      this.ctx.setShareEnabled(true)
      this.ctx.adoptProject(project)
      this.ctx.setProject(project)
      this.letGo?.()
      this.letGo = letGo
      this.ctx.resetViews()
      const caption = captionOf(project.resource.data?.properties, this.locale())
      this.remember({
        path: projectPath,
        name: gameName(project),
        caption,
        sceneCount: project.scenes.length,
      })
      this.ctx.showAtlas()
      if (this.ctx.openFirstSteps(options.shared ? null : projectPath)) return 'opened'
      if (options.openStartMap) {
        const startId = project.resource.data?.startup?.initialMapId ?? project.scenes[0]?.id
        if (startId) this.ctx.openMap(startId)
      }
      return 'opened'
    } catch (error) {
      console.error('[ProjectLifecycle] Failed to load project:', error)
      if (error instanceof ProjectFileError) options.onBrokenFile?.(error.file)
      if (!options.quietFailure) this.sayFailure(error, projectPath)
      return 'failed'
    } finally {
      loaded()
      if (this.letGo !== letGo) letGo?.()
    }
  }

  private sayFailure(error: unknown, projectPath: string): void {
    const file = error instanceof ProjectFileError ? error.file : null
    const words = file
      ? _('The game did not open: “%s” is broken or missing').replace('%s', () => file)
      : _('Failed to load project')
    if (this.ctx.offerEarlier(words, projectPath)) return
    if (file) this.ctx.showNotice(words)
    else this.ctx.showToast(words)
  }

  /** Open the copy of a host's game that was just written. Answers whether it did. */
  async loadSandbox(projectPath: string): Promise<boolean> {
    return (await this.load(projectPath, { shared: true })) === 'opened'
  }

  /**
   * Tear down the active project + any live session before returning to
   * the welcome view — the reverse of {@link load}. Switching the view
   * alone would leak the project, the session and the engine, and layer
   * any reopened project on stale state.
   */
  async close(): Promise<void> {
    await this.leave('close', () => this.tearDown())
  }

  private async tearDown(): Promise<void> {
    this.withdrawOffer?.()
    this.withdrawOffer = null
    try {
      await this.ctx.leaveSession()
    } catch (err) {
      console.warn('[ProjectLifecycle] leaveSession during close failed:', err)
    }
    // For edits made while the other person was told.
    if (!(await this.mayGo('close'))) return
    this.ctx.detachCollab()
    this.ctx.endRun()
    this.ctx.setProject(null)
    this.letGo?.()
    this.letGo = null
    this.ctx.setShareEnabled(false)
    this.ctx.showWelcome()
  }
}
