import type { ViewName } from './view-mode-map.ts'

/** On the open map, or as the "Play from the start" of a page without one. */
export type PlayPlace = 'here' | 'from-start'

/** What the way to the start map needs from the window. */
export interface PlayFromStartContext {
  view(): ViewName | null
  /** The engine has a map; the map page is shown a moment before that. */
  mapIsUp(): boolean
  /** The map worked on last, also while another page is up. */
  currentMapId(): string | null
  /** `null` while no project is open. */
  project(): { startMapId: string | null; hasHero: boolean } | null
  /** Open a map in the map editor; `ready` once a game can begin on it. */
  openMap(mapId: string, ready: () => void): void
  hasMap(mapId: string): boolean
  /** The map of the run that lies below the page; `null` where none does. */
  mapOfRun(): string | null
  /** End that run, so that one can begin on another map. `false`: friends play in it, and the person keeps it. */
  endRun(): Promise<boolean>
  reportNoStartMap(): void
  reportNoHero(): void
}

/**
 * "Play from the start" from a page that has no map open: a run needs the
 * engine of the map editor, so the start map is opened there first.
 */
export class PlayFromStart {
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

  /**
   * To the map whose run lies below the page; `true` once it is there. `null` when none does, so
   * that the map is in front already. `false` when somebody who builds along has deleted it.
   */
  backToRun(): Promise<boolean> | null {
    const mapId = this.ctx.mapOfRun()
    if (mapId === null) return null
    return this.travelling || !this.ctx.hasMap(mapId) ? Promise.resolve(false) : this.travelTo(mapId)
  }

  /** `true` once a new game can begin; `false` when none should, said where it matters. */
  async reachMap(): Promise<boolean> {
    // On a map the game begins right there.
    if (this.ctx.view() === 'map') return this.waitForMap()
    const project = this.ctx.project()
    if (!project || this.travelling) return false
    const mapId = project.startMapId
    if (!mapId || !this.ctx.hasMap(mapId)) {
      this.ctx.reportNoStartMap()
      return false
    }
    if (!project.hasHero) {
      this.ctx.reportNoHero()
      return false
    }
    if (this.ctx.mapOfRun() !== null && !(await this.endRun())) return false
    return this.travelTo(mapId)
  }

  /** A second press while that is asked asks nothing more. */
  private async endRun(): Promise<boolean> {
    this.travelling = true
    try {
      return await this.ctx.endRun()
    } finally {
      this.travelling = false
    }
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
}
