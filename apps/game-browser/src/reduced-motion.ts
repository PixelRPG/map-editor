import type { Engine } from '@pixelrpg/engine'

/** Hand the person's "reduce motion" preference to the engine, now and whenever it changes. */
export function reportReducedMotion(engine: Engine): void {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)')
  const report = (): void => engine.setReducedMotion(query.matches)
  report()
  query.addEventListener('change', report)
}
