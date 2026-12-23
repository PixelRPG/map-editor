import type { UiScreen } from '../types/data/ProjectUi.ts'
import type { Extent } from '../utils/play-camera.ts'

/** What `UiScreen.resolution` can name, in game pixels. */
export const UI_RESOLUTIONS = {
  '240x160': { width: 240, height: 160 },
  '320x180': { width: 320, height: 180 },
  '384x216': { width: 384, height: 216 },
  '320x240': { width: 320, height: 240 },
} as const satisfies Record<string, Extent>

export type UiResolutionId = keyof typeof UI_RESOLUTIONS

/** What a fixed picture measures when nobody chose, or chose something this build does not know. */
export const DEFAULT_UI_RESOLUTION: UiResolutionId = '320x180'

const ZOOMS: readonly unknown[] = ['dynamic', 'fixed'] satisfies UiScreen['zoom'][]

function isKnownResolution(id: unknown): id is UiResolutionId {
  return typeof id === 'string' && Object.hasOwn(UI_RESOLUTIONS, id)
}

/**
 * The size of the fixed picture in game pixels, or `null` for a run that fills
 * the screen: the default, also for a `zoom` that is not usable. Never throws,
 * whatever the file holds.
 */
export function resolveUiScreen(screen: UiScreen | undefined): Extent | null {
  if (screen?.zoom !== 'fixed') return null
  return UI_RESOLUTIONS[isKnownResolution(screen.resolution) ? screen.resolution : DEFAULT_UI_RESOLUTION]
}

/**
 * What is malformed in a stored `ui.screen`, one line each. An unknown
 * `resolution` is not: it may be one of a newer build.
 */
export function uiScreenErrors(value: unknown): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return ['screen is not an object']
  const { zoom, resolution } = value as Record<string, unknown>
  const errors: string[] = []
  if (!ZOOMS.includes(zoom)) errors.push('screen.zoom must be "dynamic" or "fixed"')
  if (resolution !== undefined && typeof resolution !== 'string') {
    errors.push('screen.resolution must be the id of a picture size')
  }
  return errors
}

/** What a load reports about `ui.screen`. */
export function uiScreenWarnings(value: unknown): string[] {
  const warnings = uiScreenErrors(value)
  const resolution = (value as Partial<UiScreen> | null)?.resolution
  if (typeof resolution === 'string' && !isKnownResolution(resolution)) {
    warnings.push(`screen.resolution "${resolution}" is not a size this build has, "${DEFAULT_UI_RESOLUTION}" is used`)
  }
  return warnings
}
