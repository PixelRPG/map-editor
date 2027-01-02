import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { TaskNewsComponent } from '../components/task-news.component.ts'
import { areFriendsIn } from '../services/building-alone.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { looksOn } from '../services/looks-on.ts'
import { TASK_WORDS } from '../services/menu-words.ts'
import { NewsClock } from '../services/news-clock.ts'
import { type TaskStatus, taskStatuses } from '../services/task-list.ts'
import { isPlayedHere, isWorldAlive, whenPlayTurns } from '../services/runtime-mode.ts'
import { type LocalizedText, playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import type { TaskData } from '../types/data/TaskData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot this system writes its line to. */
export const TASK_SLOT = 'tasks'

/**
 * Says in one line at the top when there is something new to do, and when
 * something is done.
 *
 * There is no queue of what happened. When a line can begin, how the tasks
 * stand is compared with what the player was last told, so a line is true
 * while it is there, a task that opened and was done during a dialogue is one
 * line, and nothing is said twice. A run, a new one or one from a save, begins
 * knowing how things stand and says nothing about it.
 *
 * It also remembers what is done, so that it stays done (`players[id].doneTasks`).
 */
export class TaskSystem extends System {
  public readonly systemType = SystemType.Update
  /** Writes down what is done, where the run is led; without that the run would not remember it. */
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private statuses: ReadonlyMap<string, TaskStatus> = new Map()
  private seenRevision = -1
  private readonly clock = new NewsClock()

  constructor(
    private readonly tasks: readonly TaskData[] = [],
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
    private readonly events?: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  /** Switch the language of the line; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      whenPlayTurns(scene, (isPlayed) => {
        this.clock.startOver()
        setHudSlot(scene, TASK_SLOT, null)
        // From here on and not from the first frame: that one may already change something.
        if (isPlayed) {
          const told = new Map(this.look(scene))
          SessionState.set(scene, new TaskNewsComponent(told, null, SessionState.get(scene, TaskNewsComponent)?.known))
        } else if (!isWorldAlive(scene)) SessionState.unset(scene, TaskNewsComponent)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, TASK_SLOT, null)
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    const news = scene && SessionState.get(scene, TaskNewsComponent)
    if (!scene || !news) return
    if (!isPlayedHere(scene)) {
      // Whoever builds is told nothing. What friends do meanwhile is done all the same.
      if (areFriendsIn(scene.engine)) this.look(scene)
      return
    }
    const statuses = this.look(scene)
    const { clock } = this
    if (news.line && statuses.get(news.line.id) !== news.line.status) news.line = null
    if (clock.pass(scene, news.line, elapsedMs)) news.line = null
    if (!news.line && clock.isCalm) this.begin(news)

    const line = clock.isCalm ? news.line : null
    setHudSlot(scene, TASK_SLOT, line && this.wordsOf(line))
    if (line && clock.show(line, elapsedMs)) news.line = null
  }

  /** How the tasks stand now. Worked out again only when the save record changed. */
  private look(scene: Scene): ReadonlyMap<string, TaskStatus> {
    const store = SessionState.get(scene, GameSaveStateComponent)
    if ((store?.revision ?? 0) === this.seenRevision) return this.statuses
    const known = SessionState.get(scene, TaskNewsComponent)?.known
    // One that is done may open the next, or be all the next one waited for. Each round has a new one done.
    do {
      this.statuses = taskStatuses(this.tasks, store, known)
      for (const [id, status] of this.statuses) if (status !== 'hidden') known?.add(id)
    } while (store && this.remember(scene, store))
    this.seenRevision = store?.revision ?? 0
    return this.statuses
  }

  /** Keep what is done now, in the half of the first player; `true` if that was news. A task nobody knows about yet is not done. */
  private remember(scene: Scene, store: GameSaveStateComponent): boolean {
    if (looksOn(scene)) return false
    const known = Object.values(store.record.players).flatMap(({ doneTasks = [] }) => doneTasks)
    const fresh = [...this.statuses].flatMap(([id, status]) => (status === 'done' && !known.includes(id) ? [id] : []))
    if (fresh.length === 0) return false
    store.playerRecord(this.localPlayerId)
    store.commit(({ players }) => {
      const mine = players[this.localPlayerId]
      mine.doneTasks = [...(mine.doneTasks ?? []), ...fresh]
    })
    SessionState.notifyMutation(scene, store)
    this.events?.emit(EngineEvent.TASK_DONE, {})
    return true
  }

  /** Begin the next line there is to say: what is done comes before what there is to do next. */
  private begin(news: TaskNewsComponent): void {
    const changed = this.tasks.filter(({ id }) => this.statuses.get(id) !== news.told.get(id))
    for (const status of ['done', 'open'] as const) {
      const task = changed.find(({ id }) => this.statuses.get(id) === status)
      if (!task) continue
      news.told.set(task.id, status)
      news.line = { id: task.id, status, shownMs: 0 }
      return
    }
    // What the player no longer knows about goes without a word.
    for (const { id } of changed) news.told.set(id, 'hidden')
  }

  private wordsOf({ id, status }: { id: string; status: TaskStatus }) {
    const say = (text: LocalizedText | undefined) => playedText(text, this.languages, this.locale)
    const title = say(this.tasks.find((task) => task.id === id)?.title)
    const lead = say(status === 'done' ? TASK_WORDS.done : TASK_WORDS.toDo)
    return { icon: status === 'done' ? ('done' as const) : undefined, text: `${lead}: ${title}` }
  }
}
