import type { Engine as ExcaliburEngine } from 'excalibur'
import type { PlayLine } from '../play-line/long-messages.ts'
import { gameMark } from '../play-line/marks.ts'
import { Onlooker } from '../play-line/onlooker.ts'
import { RunLeader } from '../play-line/run-leader.ts'
import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { EngineBus } from '../utils/engine-bus.ts'
import type { ProjectLoader } from './project-loader.ts'

export interface PlayTogetherHost {
  readonly excalibur: Pick<ExcaliburEngine, 'on' | 'off'>
  readonly events: EngineBus
  readonly loader: ProjectLoader
  activeScene(): MapScene | null
  project(): GameProjectResource | null
  /** In ms; only a test has another one than the page. */
  readonly now?: () => number
}

/** A page nobody sees gets no frames; the others still have to hear that somebody is there. */
const SIGN_OF_LIFE_MS = 500

/** Leads the run of this engine for others, or shows the one another device leads. */
export class PlayTogether {
  private leader: RunLeader | null = null
  private onlooker: Onlooker | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private last: MapScene | null = null

  constructor(private readonly host: PlayTogetherHost) {
    host.excalibur.on('postupdate', this.afterFrame)
    host.excalibur.on('preupdate', this.beforeFrame)
  }

  /** Whoever is at the other end of `line` sees what is played here from now on. Returns what ends it. */
  lead(line: PlayLine): () => void {
    this.leader ??= new RunLeader(
      {
        events: this.host.events,
        scene: () => this.sceneOnScreen(),
        gameMark: () => this.gameMark(),
        mapMark: (mapId) => this.host.loader.markOf(mapId),
      },
      this.host.now,
    )
    this.timer ??= setInterval(this.afterFrame, SIGN_OF_LIFE_MS)
    return this.leader.admit(line)
  }

  /** Show what is played at the other end of `line`, in the place of whatever is on the screen. */
  lookOn(line: PlayLine): Onlooker {
    this.onlooker?.dispose()
    const { events, loader } = this.host
    this.onlooker = new Onlooker(
      {
        events,
        gameMark: () => this.gameMark(),
        prepare: (mapId, homes) => loader.prepareMap(mapId, homes),
        show: (start) => loader.lookOn(start),
      },
      line,
      this.host.now,
    )
    return this.onlooker
  }

  /** How many look on at what is played here. */
  get guestCount(): number {
    return this.leader?.guestCount ?? 0
  }

  dispose(): void {
    this.stopLeading()
    this.onlooker?.dispose()
    this.onlooker = null
    this.host.excalibur.off('postupdate', this.afterFrame)
    this.host.excalibur.off('preupdate', this.beforeFrame)
  }

  private readonly afterFrame = () => {
    // Whoever hangs up says nothing here.
    if (this.leader?.guestCount === 0) this.stopLeading()
    this.leader?.tick()
  }
  private readonly beforeFrame = () => this.onlooker?.tick()

  private stopLeading(): void {
    this.leader?.dispose()
    this.leader = null
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private gameMark(): string {
    const project = this.host.project()
    return project ? gameMark(project.data) : ''
  }

  /** On the way to the same map again there is a moment without any; that is no end of the run. */
  private sceneOnScreen() {
    const scene = this.host.activeScene()
    if (scene || !this.host.loader.isChanging) this.last = scene
    return this.last && { scene: this.last, map: this.last.mapResource.mapData }
  }
}
