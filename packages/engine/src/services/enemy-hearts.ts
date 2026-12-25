import type { UiRect } from './ui-anchor.ts'

/** Two rows of five: more are not counted in a fight. */
const MOST_HEARTS = 10

export interface Hearts {
  readonly filled: number
  readonly total: number
}

/**
 * The hearts over an enemy that was hit. `null` for one that a single heart
 * keeps up: it is there or it is gone. An enemy with more than ten shows ten
 * that stand for all, and one that is still there has at least one.
 */
export function enemyHearts(hp: number, maxHp: number): Hearts | null {
  if (maxHp <= 1 || hp <= 0) return null
  if (maxHp <= MOST_HEARTS) return { filled: Math.min(hp, maxHp), total: maxHp }
  return { filled: Math.min(MOST_HEARTS, Math.ceil((hp / maxHp) * MOST_HEARTS)), total: MOST_HEARTS }
}

/** Over the middle of `figure`, below it where the `screen` ends above, and never off the screen. */
export function heartsPlace(
  figure: UiRect,
  hearts: { readonly width: number; readonly height: number },
  screen: { readonly width: number; readonly height: number },
): { x: number; y: number } {
  const inside = (at: number, size: number, room: number) => Math.round(Math.max(0, Math.min(at, room - size)))
  const above = figure.y - hearts.height
  return {
    x: inside(figure.x + (figure.width - hearts.width) / 2, hearts.width, screen.width),
    y: inside(above >= 0 ? above : figure.y + figure.height, hearts.height, screen.height),
  }
}
