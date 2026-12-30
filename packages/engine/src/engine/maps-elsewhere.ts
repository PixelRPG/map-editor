import type { Engine as ExcaliburEngine } from 'excalibur'
import type { MapScene } from '../scenes/map.scene.ts'
import { heroesIn } from '../services/heroes.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { bringToLife, putAway, shownMap } from '../services/scene-life.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { closeScene, emptyScene } from './scene-swap.ts'

/**
 * The maps of a run that are played beside the one on the screen, by their
 * ids. Excalibur knows only the scene it shows, so they are stepped here, after
 * that one and by the same frame. They live as long as somebody is on them and the run is on.
 */
export class MapsElsewhere {
  private readonly maps = new Map<string, MapScene>()

  constructor(private readonly excalibur: ExcaliburEngine) {
    excalibur.on('postupdate', ({ elapsed }) => this.step(elapsed))
  }

  /** Play `scene` from now on. Whoever begins on it stands there when this returns, before the first `await`. */
  async add(mapId: string, scene: MapScene): Promise<void> {
    this.end(mapId)
    this.maps.set(mapId, scene)
    bringToLife(this.excalibur, scene)
    await scene._initialize(this.excalibur).catch((error: unknown) => {
      this.end(mapId)
      throw error
    })
  }

  has(mapId: string): boolean {
    return this.maps.has(mapId)
  }

  get(mapId: string): MapScene | undefined {
    return this.maps.get(mapId)
  }

  /** Whoever is still on it has no hero from now on. */
  end(mapId: string): void {
    const scene = this.maps.get(mapId)
    if (!scene) return
    this.maps.delete(mapId)
    putAway(this.excalibur, scene)
    closeScene(scene)
    emptyScene(scene)
  }

  /** It goes on on the screen: it is not stepped here any more, and nothing on it ends. */
  release(mapId: string): MapScene | undefined {
    const scene = this.maps.get(mapId)
    this.maps.delete(mapId)
    return scene
  }

  /** {@link release} led nowhere, for the map could not be shown: it goes on here, with whoever is on it. */
  takeBack(mapId: string, scene: MapScene): void {
    if (this.excalibur.scenes[mapId] === scene) this.excalibur.removeScene(mapId)
    this.maps.set(mapId, scene)
    mapEventsOf(scene)?.hide()
    bringToLife(this.excalibur, scene)
  }

  endAll(): void {
    for (const mapId of [...this.maps.keys()]) this.end(mapId)
  }

  /** A pause of the map on the screen holds all of them. */
  private step(elapsedMs: number): void {
    if (this.maps.size === 0) return
    const shown = shownMap(this.excalibur)
    if (!shown || !isRuntimeModeActive(shown) || isRunPaused(shown)) return
    for (const [mapId, scene] of [...this.maps]) {
      if (!scene.isInitialized) continue
      scene.update(this.excalibur, elapsedMs)
      if (heroesIn(scene).length === 0) this.end(mapId)
    }
  }
}
