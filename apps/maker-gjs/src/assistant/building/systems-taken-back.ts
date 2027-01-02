import { BUILT_IN_GAME_SYSTEMS, GAME_UI, type GameSystemSettings, sameJsonValue, takenBack } from '@pixelrpg/engine'

import type { Changed } from '../../services/built-step.ts'
import type { Later } from './difference.ts'

type System = GameSystemSettings[string]

/**
 * `now` without what a call did to the switches and the settings of the game
 * systems. A setting somebody else chose since stays, and where it is the very
 * same one, `later` hears what it is.
 */
export function systemsTakenBack(
  now: GameSystemSettings = {},
  { before, after }: Changed<GameSystemSettings>,
  later: Later,
): GameSystemSettings {
  const next = { ...now }
  for (const id of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const [was, is] = [before?.[id], after?.[id]]
    if (sameJsonValue(was, is)) continue
    const absent: System = { enabled: BUILT_IN_GAME_SYSTEMS[id]?.editor.base === true }
    const back = takenBack(whole(now[id] ?? absent), whole(is ?? absent), whole(was ?? absent), ({ path }) =>
      later(settingTold(id, path.at(-1) ?? '')),
    )
    const { config, ...system } = back
    const entry = Object.keys(config).length > 0 ? back : system
    // Nobody had touched it before the call, and nothing of it is left.
    if (was === undefined && sameJsonValue(entry, absent)) delete next[id]
    else next[id] = entry
  }
  return next
}

/** With its settings, also where there are none: so one that somebody else added is no change of the others. */
const whole = (system: System) => ({ ...system, config: system.config ?? {} })

const settingTold = (id: string, key: string) =>
  id === GAME_UI && key === 'players' ? 'how many can play together' : `"${key}" of ${id}`
