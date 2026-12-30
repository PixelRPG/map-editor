import type { Seat } from './seats.ts'

/** Often enough to read how long somebody is away, and seldom enough that the seats are not new all the time. */
export const AWAY_STEP_MS = 10_000

/** Whether nothing comes from them just now, and their seat waits. */
export const isAway = ({ source }: Pick<Seat, 'source'>): boolean =>
  source.kind === 'line' && source.awayMs !== undefined
