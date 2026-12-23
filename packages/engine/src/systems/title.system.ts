import { type EventEmitter, ImageSource, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TitleStateComponent } from '../components/title-state.component.ts'
import { canQuit } from '../services/host-quit.ts'
import { openMenu, replaceMenuPage } from '../services/menu-state.ts'
import { optionRows } from '../services/options-menu.ts'
import type { SaveHost } from '../services/save-store.ts'
import { type GameWithOptions, sceneOptions } from '../services/scene-options.ts'
import { drawTitleBackdrop, eraseTitleBackdrop, type TitleBackdrop } from '../services/title-backdrop.ts'
import {
  CONTINUE_GAME_ROW,
  LOOK_AGAIN_ROW,
  NEW_GAME_ROW,
  newestSave,
  TITLE_PAGE,
  titlePage,
} from '../services/title-menu.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { toFetchUrl } from '../utils/file.ts'
import { formatErrorMessage } from '../utils/format-error.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** A store that answers sooner is not worth a window saying "One moment". */
const QUIET_MS = 250
/** After this the player can begin without the store. */
const PATIENCE_MS = 5000

/**
 * The title page while {@link TitleStateComponent} is there: the backdrop, the
 * rows, and what they do. How a game begins is up to the engine, which hears
 * `NEW_GAME_REQUESTED` and `LOAD_REQUESTED`; either takes the page away.
 */
export class TitleSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private title: TitleStateComponent | null = null
  private picture: ImageSource | null = null
  private backdrop: TitleBackdrop | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    /** Absent = this game cannot be saved. */
    private readonly host?: SaveHost,
    private readonly game: GameWithOptions = {},
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      SessionState.subscribe(scene, TitleStateComponent, (title) => {
        if (title === this.title) return
        this.close()
        if (title) this.open(title)
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) SessionState.unset(scene, TitleStateComponent)
      }),
      this.events.on(EngineEvent.MENU_ROW_PICKED, ({ page, row }) => {
        if (page === TITLE_PAGE && this.title) this.pick(this.title, row)
      }),
      this.events.on(EngineEvent.SAVE_LOAD_FAILED, ({ slotId }) => {
        if (!this.title || !slotId || this.title.begun !== slotId) return
        this.title.failed.add(slotId)
        this.letPick(this.title)
      }),
      this.events.on(EngineEvent.ERROR, () => this.title && this.letPick(this.title)),
    )
  }

  public dispose(): void {
    if (this.scene) SessionState.unset(this.scene, TitleStateComponent)
    this.close()
    this.subscriptions.closeAll()
    this.scene = null
  }

  /** Keeps the backdrop as large as the surface and in the colour of the skin. */
  public onUpdate(): void {
    if (!this.scene || !this.title) return
    this.backdrop = drawTitleBackdrop(this.scene, this.picture, this.backdrop)
  }

  private open(title: TitleStateComponent): void {
    this.title = title
    this.onUpdate()
    if (title.picture) void this.loadPicture(title, title.picture)
    void this.read(title)
  }

  private close(): void {
    if (this.backdrop) eraseTitleBackdrop(this.backdrop)
    this.title = null
    this.picture = null
    this.backdrop = null
  }

  private async loadPicture(title: TitleStateComponent, path: string): Promise<void> {
    const picture = new ImageSource(toFetchUrl(path))
    try {
      await picture.load()
      if (this.title === title) this.picture = picture
    } catch (error) {
      this.logger.warn(`[TitleSystem] title.image "${path}" is not used: ${formatErrorMessage(error)}`)
    }
  }

  private async read(title: TitleStateComponent): Promise<void> {
    const reading = ++title.reading
    const waits = () => this.title === title && title.reading === reading
    const answer = (slots: TitleStateComponent['slots']) => {
      title.reading++
      title.slots = slots
      title.unreadable = slots === null
      this.show(title)
    }
    const store = this.host?.isGuest() ? null : this.host?.store()
    if (!store) return answer([])

    title.slots = null
    title.unreadable = false
    setTimeout(() => waits() && this.show(title), QUIET_MS)
    setTimeout(() => waits() && answer(null), PATIENCE_MS)
    let slots: TitleStateComponent['slots'] = null
    try {
      slots = await store.list()
    } catch (error) {
      this.logger.error('[TitleSystem] the saves could not be read:', error)
    }
    if (waits()) answer(slots)
  }

  /** Draw the page anew where it is open, also below another one. The cursor stays on its row. */
  private show(title: TitleStateComponent): void {
    const { scene } = this
    if (!scene) return
    const { slots, unreadable, failed, begun } = title
    const page = titlePage({
      name: this.host?.projectName ?? '',
      slots,
      unreadable,
      failed,
      loading: begun === 'new-game' ? null : begun,
      options: optionRows(sceneOptions(scene, this.game)).length > 0,
      quit: canQuit(scene.engine),
    })
    if (SessionState.get(scene, MenuStateComponent)) replaceMenuPage(scene, page)
    else openMenu(scene, page)
  }

  private pick(title: TitleStateComponent, row: string): void {
    // A second press while the first one is carried out would begin twice.
    if (title.begun) return
    if (row === NEW_GAME_ROW) {
      title.begun = 'new-game'
      this.events.emit(EngineEvent.NEW_GAME_REQUESTED, {})
    } else if (row === CONTINUE_GAME_ROW) {
      const newest = newestSave(title.slots, title.failed)
      if (!newest) return
      title.begun = newest.slotId
      this.show(title)
      this.events.emit(EngineEvent.LOAD_REQUESTED, { slotId: newest.slotId })
    } else if (row === LOOK_AGAIN_ROW) {
      void this.read(title)
      this.show(title)
    }
  }

  private letPick(title: TitleStateComponent): void {
    title.begun = null
    if (title.slots || title.unreadable) this.show(title)
  }
}
