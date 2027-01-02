import type { Scene } from 'excalibur'
import type { GameSystemSpec } from '../game-systems/game-system-spec.ts'
import { effectiveGameSystems } from '../game-systems/registry.ts'
import { isSceneUnderWay } from '../services/scene-under-way.ts'
import type { GameProjectData } from '../types/data/index.ts'

/** The rules that go on and off in `run` when it gets those of `now`. */
function switchedSystems(run: GameProjectData, now: GameProjectData): { on: GameSystemSpec[]; off: GameSystemSpec[] } {
  const [before, after] = [effectiveGameSystems(run), effectiveGameSystems(now)]
  return {
    on: after.filter((system) => !before.includes(system)),
    off: before.filter((system) => !after.includes(system)),
  }
}

/**
 * Whether the rules may go on and off as `now` has them while `run` goes on at `maps`. They wait for a talk, a
 * scene and a shop, whose list would break off, and one that goes off waits for whoever is in the middle of it.
 */
export function mayRulesChange(run: GameProjectData, now: GameProjectData, maps: readonly Scene[]): boolean {
  const { on, off } = switchedSystems(run, now)
  if (on.length === 0 && off.length === 0) return true
  return !maps.some((map) => isSceneUnderWay(map) || off.some((system) => system.isInUse?.(map)))
}
