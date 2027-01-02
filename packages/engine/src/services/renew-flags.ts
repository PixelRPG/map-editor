import { initialFlagValues, type WorldRecord } from '../components/game-save-state.component.ts'
import { type FlagData, flagValueFitsKind } from '../types/data/FlagData.ts'

/**
 * The flags of the game are others now than `before`, and `world` remembers a run that goes on.
 * One that is new, or that nobody has set, begins from its first value as it is now. What the
 * game has set stays, as long as the flag can still hold it.
 */
export function renewFlagValues(world: WorldRecord, before: readonly FlagData[], now: readonly FlagData[]): void {
  const old = initialFlagValues(before)
  for (const { id, initial, kind } of now) {
    const value = world.flags[id]
    if (value === old[id] || !flagValueFitsKind(value, kind)) world.flags[id] = initial
    for (const own of Object.values(world.things))
      if (Object.hasOwn(own, id) && !flagValueFitsKind(own[id], kind)) delete own[id]
  }
}
