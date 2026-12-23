import type { Engine as ExcaliburEngine } from 'excalibur'

/**
 * Canvas edges that in-game UI must stay clear of: host chrome drawn over
 * the game view (the phone's on-screen controls and bottom sheet) and a
 * device's own safe area. Unlike {@link ViewportInset} this never moves the
 * camera. CSS pixels, as the host measures them.
 */
export interface UiInset {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

export const EMPTY_UI_INSET: UiInset = { top: 0, right: 0, bottom: 0, left: 0 }

const insets = new WeakMap<ExcaliburEngine, UiInset>()

/** Reject NaN / negative / non-finite values at the boundary; a side left out is 0. */
export function normalizeUiInset(inset: Partial<UiInset> | null | undefined): UiInset {
  const side = (value: number | undefined): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
  const top = side(inset?.top)
  const right = side(inset?.right)
  const bottom = side(inset?.bottom)
  const left = side(inset?.left)
  return top || right || bottom || left ? { top, right, bottom, left } : EMPTY_UI_INSET
}

export function setUiInset(engine: ExcaliburEngine, inset: Partial<UiInset> | null | undefined): void {
  insets.set(engine, normalizeUiInset(inset))
}

export function getUiInset(engine: ExcaliburEngine | undefined | null): UiInset {
  return (engine && insets.get(engine)) || EMPTY_UI_INSET
}
