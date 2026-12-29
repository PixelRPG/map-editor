import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { beginAnewPage, GAME_OVER_PAGE, gameOverPage, TO_TITLE_ROW, TRY_AGAIN_ROW } from '../services/game-over-menu.ts'
import { runHome } from '../services/run-home.ts'
import { holdEndedRun, RUN_OVER_QUIET_MS } from '../services/run-over.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { SaveOfferPage } from '../services/save-offer.ts'
import type { SaveHost } from '../services/save-store.ts'
import { NEW_GAME_ROW } from '../services/title-menu.ts'
import type { ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * A run that is lost: on `GAME_OVER` the world stands still where it is, what is
 * open closes ({@link whenRunIsOver}), and after a moment a page offers the
 * ways on. Who decides that a game is over is another matter: a fight, today.
 * A story that ends well is `EndingSystem`'s.
 */
export class GameOverSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private page: SaveOfferPage | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    /** Absent = this game cannot be saved. */
    private readonly host?: SaveHost,
    private readonly languages?: ProjectLanguages,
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
        id: GAME_OVER_PAGE,
        build: (offer) => gameOverPage(offer, runHome(scene.engine)),
        begin: {
          [TO_TITLE_ROW]: () => this.events.emit(EngineEvent.TITLE_REQUESTED, {}),
          [NEW_GAME_ROW]: () => this.events.emit(EngineEvent.NEW_GAME_REQUESTED, {}),
          [TRY_AGAIN_ROW]: () => this.events.emit(EngineEvent.NEW_GAME_REQUESTED, { here: true }),
        },
        ask: (offer, row) => (row === TO_TITLE_ROW ? null : beginAnewPage(offer, row)),
        // The newest save of the device may be from the end of another playthrough.
        offered: () => SessionState.get(scene, SaveSessionComponent)?.saves.slots ?? new Set(),
      },
      this.languages,
    )
    this.subscriptions.add(
      this.events.on(EngineEvent.GAME_OVER, () => {
        if (!isRuntimeModeActive(scene)) return
        if (!SessionState.get(scene, GameOverStateComponent)) SessionState.set(scene, new GameOverStateComponent())
      }),
      SessionState.subscribe(scene, GameOverStateComponent, (over) => {
        if (over && !over.ending) this.begin(scene, over)
        else this.page?.close()
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) SessionState.unset(scene, GameOverStateComponent)
      }),
      ...this.page.listen(),
    )
  }

  public dispose(): void {
    this.page?.close()
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(): void {}

  private begin(scene: Scene, over: GameOverStateComponent): void {
    holdEndedRun(scene)
    setTimeout(() => {
      if (this.scene === scene && SessionState.get(scene, GameOverStateComponent) === over) this.page?.open(over.offer)
    }, RUN_OVER_QUIET_MS)
  }
}
