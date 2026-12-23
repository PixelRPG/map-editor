import type { NamedSurface } from '@pixelrpg/engine'

/**
 * The surfaces an author can name for a tile (`tileProperties.surface`),
 * in the order every picker lists them; `null` is "None".
 *
 * GTK-free, so the brush dialog's model can read it under node too.
 */
export const SURFACE_KEYS = [
  null,
  'grass',
  'dirt',
  'stone',
  'wood',
  'water',
  'sand',
  'snow',
] as const satisfies readonly (NamedSurface | null)[]

export type SurfaceKey = (typeof SURFACE_KEYS)[number]
