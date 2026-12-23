import type { Engine as ExcaliburEngine } from 'excalibur'
import type { UiRect } from './ui-anchor.ts'

const NOTHING: readonly UiRect[] = []
const covered = new WeakMap<ExcaliburEngine, readonly UiRect[]>()

const same = (a: UiRect, b: UiRect | undefined) =>
  !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/**
 * Say which parts of the canvas the host draws over: a toolbar, a button of
 * its own. In CSS pixels of the canvas, all of them each time. What covers a
 * whole edge is `setUiInset`.
 */
export function setCoveredAreas(engine: ExcaliburEngine, rects: readonly UiRect[]): void {
  const next = rects.filter(
    ({ x, y, width, height }) => [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0,
  )
  const before = getCoveredAreas(engine)
  if (next.length === before.length && next.every((rect, i) => same(rect, before[i]))) return
  covered.set(engine, next)
}

/** What {@link setCoveredAreas} said last, the same object until it says something else. */
export function getCoveredAreas(engine: ExcaliburEngine | undefined | null): readonly UiRect[] {
  return (engine && covered.get(engine)) || NOTHING
}
