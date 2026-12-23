import type { Engine as ExcaliburEngine } from 'excalibur'
import { enginePicture } from './game-picture.ts'

/**
 * Canvas edges that in-game UI must stay clear of: host chrome drawn over
 * the game view (the phone's bottom sheet) and a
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

/** What the host and the device cover, as {@link setUiInset} was told. */
export function getHostInset(engine: ExcaliburEngine | undefined | null): UiInset {
  return (engine && insets.get(engine)) || EMPTY_UI_INSET
}

/**
 * What in-game UI keeps clear of: {@link getHostInset}, and with a fixed
 * picture the whole border around it. The same object until one of them
 * changes, so holding on to it tells a change apart.
 */
export function getUiInset(engine: ExcaliburEngine | undefined | null): UiInset {
  const host = getHostInset(engine)
  return (engine && enginePicture(engine, host)?.inset) || host
}
