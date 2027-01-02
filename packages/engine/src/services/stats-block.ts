import { Logger } from 'excalibur'
import type { StatsComponent } from '../components/stats.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'

/** How much steeper each level's experience requirement gets. */
const EXP_CURVE = 1.5
/** Hit points a level-up adds to the live maximum. */
const MAX_HP_PER_LEVEL = 1
/** Level-ups a remembered level may stand for. The curve makes more unreachable in play. */
const MAX_LEVEL_UPS = 99

/** A fresh live block matching `authored`, hp clamped into range, without gear. */
export function seededStats(authored: StatsComponent): StatsRuntimeComponent {
  return new StatsRuntimeComponent(
    Math.min(authored.hp, authored.maxHp),
    authored.maxHp,
    authored.level,
    authored.exp,
    authored.expToNext,
  )
}

/** One level up: the next threshold and the higher maximum. What it does to `hp` is the caller's. */
export function raiseLevel(live: StatsRuntimeComponent): void {
  live.level += 1
  live.expToNext = Math.max(1, Math.round(live.expToNext * EXP_CURVE))
  live.maxHp += MAX_HP_PER_LEVEL
}

/**
 * The live block of a hero who comes back with remembered `data`
 * (`{ hp, outOf, level, exp }`), measured against what the project says today and
 * the gear already summed into `authored`.
 *
 * `data` may come from a file. A value that makes no sense keeps the
 * hero's starting one, and one warning names every value left out. An
 * absent value is no fault: without `hp` the hero has rested and has all
 * the hearts of today, those of levels and gear too.
 */
export function restoredStats(authored: StatsComponent, data: unknown): StatsRuntimeComponent {
  const live = seededStats(authored)
  live.maxHp = Math.max(1, live.maxHp + authored.gear.maxHp)
  live.hp = Math.min(live.hp, live.maxHp)

  const saved = data !== null && typeof data === 'object' && !Array.isArray(data) ? data : null
  const { hp, outOf, level, exp } = (saved ?? {}) as Record<string, unknown>
  const ignored: string[] = saved ? [] : ['everything']
  const accept = (name: string, value: unknown, min: number, max: number): value is number => {
    if (value === undefined) return false
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) return true
    ignored.push(name)
    return false
  }

  if (accept('level', level, authored.level, authored.level + MAX_LEVEL_UPS)) {
    while (live.level < level) raiseLevel(live)
  }
  if (accept('exp', exp, 0, live.expToNext - 1)) live.exp = exp
  // Whoever had all their hearts has all of them, also when it is another number by now.
  const isWhole = accept('outOf', outOf, 1, Number.MAX_SAFE_INTEGER) && hp === outOf
  if (saved && (hp === undefined || isWhole)) live.hp = live.maxHp
  // There may be fewer hearts today than they had left.
  else if (accept('hp', hp, 1, Number.MAX_SAFE_INTEGER)) live.hp = Math.min(hp, live.maxHp)

  if (ignored.length > 0) {
    Logger.getInstance().warn(`[stats] saved ${ignored.join(', ')} made no sense; the hero starts with their own`)
  }
  return live
}
