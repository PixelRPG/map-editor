import type { ViewName } from './view-mode-map.ts'

/** On the open map, or as the "Play from the start" of a page without one. */
export type PlayPlace = 'here' | 'from-start'

/** What the way to the start map needs from the window. */
export interface PlayFromStartContext {
  view(): ViewName | null
  playing(): boolean
  /** The engine has a map; the map page is shown a moment before that. */
  mapIsUp(): boolean
  setView(view: ViewName): void
  /** The map worked on last, also while another page is up. */
  currentMapId(): string | null
  /** `null` while no project is open. */
  project(): { startMapId: string | null; hasHero: boolean } | null
  /** Open a map in the map editor; `ready` once a game can begin on it. */
  openMap(mapId: string, ready: () => void): void
  hasMap(mapId: string): boolean
  reportNoStartMap(): void
  reportNoHero(): void
}

/**
 * "Play from the start" from a page that has no map open: a run needs the
 * engine of the map editor, so the start map is opened there first, and the
 * end of the run leads back to the page it was started from.
 */
export class PlayFromStart {
  private cameFrom: ViewName | null = null
  private mapBefore: string | null = null
  private travelling = false

  constructor(private readonly ctx: PlayFromStartContext) {}

  /**
   * Where "Play" begins from here: on the open map, as the page's own "Play
   * from the start", which the World and the Game page have, or `null` = nowhere.
   */
  place(): PlayPlace | null {
    const view = this.ctx.view()
    if (view === 'map') return this.ctx.mapIsUp() ? 'here' : null
    return view === 'world' || view === 'game' ? 'from-start' : null
  }

  /** Whether the map that opens now is only opened for the game. */
  get isOnTheWay(): boolean {
    return this.travelling
  }

  /** The map worked on before the run that begins now: the start map was opened for the game only. */
  mapLeftBehind(): string | null {
    return this.cameFrom ? this.mapBefore : this.ctx.currentMapId()
  }

  /** `true` once a new game can begin; `false` when none should, said where it matters. */
  reachMap(): Promise<boolean> {
    const from = this.ctx.view()
    // On a map the game begins right there.
    if (from === 'map') return this.waitForMap()
    const project = this.ctx.project()
    if (!project || this.travelling) return Promise.resolve(false)
    const mapId = project.startMapId
    if (!mapId || !this.ctx.hasMap(mapId)) {
      this.ctx.reportNoStartMap()
      return Promise.resolve(false)
    }
    if (!project.hasHero) {
      this.ctx.reportNoHero()
      return Promise.resolve(false)
    }
    this.cameFrom = from
    this.mapBefore = this.ctx.currentMapId()
    return this.travelTo(mapId)
  }

  /** The map page is there a moment before its map, like when a game opens on its first task. */
  private waitForMap(): Promise<boolean> {
    const mapId = this.ctx.currentMapId()
    if (this.travelling || this.ctx.mapIsUp() || !mapId) return Promise.resolve(!this.travelling)
    return this.travelTo(mapId)
  }

  private travelTo(mapId: string): Promise<boolean> {
    this.travelling = true
    return new Promise((resolve) => {
      this.ctx.openMap(mapId, () => {
        this.travelling = false
        // Whoever left the map while it loaded does not want the game any more.
        resolve(this.ctx.view() === 'map')
      })
    })
  }

  /** A run is over: back to where it was started. */
  runEnded(): void {
    const to = this.cameFrom
    this.cameFrom = null
    if (!to) return
    // Later: the game's own "Quit" ends a run from inside a frame of the engine that leaving drops.
    queueMicrotask(() => {
      if (this.ctx.view() === 'map' && !this.ctx.playing()) this.ctx.setView(to)
    })
  }

  /** The map is being left for another page: that is where the person wants to be. */
  leftMap(): void {
    this.cameFrom = null
  }
}
