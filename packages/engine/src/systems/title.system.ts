import { type EventEmitter, ImageSource, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TitleStateComponent } from '../components/title-state.component.ts'
import { beginAnewPage } from '../services/game-over-menu.ts'
import { canQuit } from '../services/host-quit.ts'
import { SaveOfferPage } from '../services/save-offer.ts'
import type { SaveHost } from '../services/save-store.ts'
import type { GameWithOptions } from '../services/scene-options.ts'
import { drawTitleBackdrop, eraseTitleBackdrop, type TitleBackdrop } from '../services/title-backdrop.ts'
import { NEW_GAME_ROW, TITLE_PAGE, titlePage } from '../services/title-menu.ts'
import type { CreditEntry } from '../types/data/CreditEntry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { toFetchUrl } from '../utils/file.ts'
import { formatErrorMessage } from '../utils/format-error.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The title page while {@link TitleStateComponent} is there: the backdrop, and a page that begins the game. */
export class TitleSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private title: TitleStateComponent | null = null
  private page: SaveOfferPage | null = null
  private picture: ImageSource | null = null
  private backdrop: TitleBackdrop | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    /** Absent = this game cannot be saved. */
    private readonly host?: SaveHost,
    private readonly game: GameWithOptions & { readonly credits?: readonly CreditEntry[] } = {},
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.page = new SaveOfferPage(
      scene,
      this.events,
      this.host,
      {
        id: TITLE_PAGE,
        build: (offer) =>
          titlePage({
            ...offer,
            name: this.host?.title ?? '',
            options: true,
            credits: (this.game.credits ?? []).length > 0,
            quit: canQuit(scene.engine),
          }),
        // The three saves of the player stay, so only the game's own is worth a question.
        ask: (offer, row) =>
          offer.slots?.some(({ slotId, kind }) => slotId === 'auto' && kind === 'ok')
            ? beginAnewPage(offer, row)
            : null,
        begin: { [NEW_GAME_ROW]: () => this.events.emit(EngineEvent.NEW_GAME_REQUESTED, {}) },
      },
      this.game.languages,
    )
    this.subscriptions.add(
      SessionState.subscribe(scene, TitleStateComponent, (title) => {
        if (title === this.title) return
        this.close()
        if (title) this.open(title)
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) SessionState.unset(scene, TitleStateComponent)
      }),
      ...this.page.listen(),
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
    this.page?.open(title.offer)
  }

  private close(): void {
    if (this.backdrop) eraseTitleBackdrop(this.backdrop)
    this.page?.close()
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
}
