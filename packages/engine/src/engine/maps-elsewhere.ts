import type { Actor, Engine as ExcaliburEngine } from 'excalibur'
import type { MapScene } from '../scenes/map.scene.ts'
import { whose } from '../services/hero-arrival.ts'
import { takeHeroOff } from '../services/hero-leaves.ts'
import { heroesIn } from '../services/heroes.ts'
import { fateOf, MapFate } from '../services/map-waits.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { bringToLife, holdStill, isHeld, putAway, shownMap } from '../services/scene-life.ts'
import { seatsOf } from '../services/seats.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { closeScene, emptyScene } from './scene-swap.ts'

/**
 * The maps of a run that are played beside the one on the screen, by their
 * ids. Excalibur knows only the scene it shows, so they are stepped here, after
 * that one and by the same frame. They live as long as somebody is on them and the run is on.
 *
 * When everybody on such a map is away for a moment and their seats wait, it is held: it stays
 * as it is, with their heroes, whatever is under way there, and goes on when one of them is back.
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

  /** A map that is played goes on here, with whoever is on it: it left the screen, or could not be shown after {@link release}. */
  take(mapId: string, scene: MapScene): void {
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
    if (!shown || !isRuntimeModeActive(shown)) return
    const isPaused = isRunPaused(shown)
    for (const [mapId, scene] of [...this.maps]) {
      if (!scene.isInitialized) continue
      const fate = fateOf(scene, scene.localPlayerId)
      if (fate === MapFate.Played) {
        if (isHeld(scene)) goOn(scene)
        if (!isPaused) scene.update(this.excalibur, elapsedMs)
        continue
      }
      holdStill(scene, true)
      // Nobody comes back to what is under way, and the story must not stand still in the middle of it.
      if (fate === MapFate.Over) scene.endWhatIsUnderWay('first')
      // Nobody moves on here who could do it. What they are like is in the record from now on.
      const gone = heroesIn(scene).filter((hero) => !hasSeat(scene, hero))
      for (const hero of gone) takeHeroOff({ ...scene.systemContext(), scene }, hero)
      if (fate === MapFate.Over) this.end(mapId)
    }
  }
}

/** Somebody is back: it goes on where it stood, but nobody is hit before they have seen where they are. */
function goOn(scene: MapScene): void {
  holdStill(scene, false)
  for (const hero of heroesIn(scene)) scene.mapEvents.emit(EngineEvent.PLAYER_BACK, { playerId: whose(hero) })
}

function hasSeat({ engine }: MapScene, hero: Actor): boolean {
  return seatsOf(engine).some(({ playerId }) => playerId === whose(hero))
}
