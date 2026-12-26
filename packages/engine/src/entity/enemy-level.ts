import type { ComponentData } from '../types/data/index.ts'

/** How strong an enemy is, in one word. */
export type EnemyLevel = 'easy' | 'normal' | 'hard'

interface EnemyNumbers {
  readonly tilesPerSec: number
  readonly attackEveryMs: number
  readonly hearts: number
}

/**
 * What each level means. It is not written down itself: whoever has these
 * numbers is on that level. "Normal" is what an enemy with no numbers has.
 *
 * Measured with a hero of three hearts: who only stands there has lost after
 * 12 s, 6 s or 4 s. Who strikes, however slowly, beats the first two for one heart.
 */
export const ENEMY_LEVELS: Readonly<Record<EnemyLevel, EnemyNumbers>> = {
  easy: { tilesPerSec: 1.5, attackEveryMs: 5000, hearts: 2 },
  normal: { tilesPerSec: 2, attackEveryMs: 2500, hearts: 3 },
  hard: { tilesPerSec: 3, attackEveryMs: 1500, hearts: 5 },
}

/** The numbers of a level as the fields of the components that have them. */
function fieldsOf({ tilesPerSec, attackEveryMs, hearts }: EnemyNumbers): Record<string, Record<string, number>> {
  return { movement: { tilesPerSec }, hostile: { attackEveryMs }, stats: { maxHp: hearts, hp: hearts } }
}

/** `components` of an enemy with the numbers of `level`. Everything else about it stays. */
export function withEnemyLevel(components: readonly ComponentData[], level: EnemyLevel): ComponentData[] {
  const fields = fieldsOf(ENEMY_LEVELS[level])
  return components.map((component) => ({ ...component, ...fields[component.type] }))
}

/** What a component without the number has. */
const UNSAID: Readonly<Record<string, Record<string, number>>> = {
  movement: { tilesPerSec: 4 },
  hostile: { attackEveryMs: ENEMY_LEVELS.normal.attackEveryMs },
  stats: { maxHp: 3, hp: 3 },
}

/** The level an enemy is on, or `null` for one with numbers of its own. */
export function enemyLevelOf(components: readonly ComponentData[]): EnemyLevel | null {
  const levels = Object.keys(ENEMY_LEVELS) as EnemyLevel[]
  const isOn = (level: EnemyLevel) => {
    const fields = fieldsOf(ENEMY_LEVELS[level])
    return components.every((component) =>
      Object.entries(fields[component.type] ?? {}).every(
        ([key, wanted]) => (component[key] ?? UNSAID[component.type][key]) === wanted,
      ),
    )
  }
  return levels.find(isOn) ?? null
}
