import { Color } from 'excalibur'

/** A dark blue that is calmer than black beside a bright map. No skin's colour: that of `paper` is light. */
const RUN_GROUND = Color.fromHex('#15192b')

/**
 * What shows where a map has no tile. A colour the map declares always wins.
 * Without one the editor shows the host's own backdrop, which follows the app
 * theme and may be light; a running game has the same dark there, whatever the theme.
 */
export function clearColour(mapColour: string | null, running: boolean, hostBackdrop: Color): Color {
  if (mapColour) return Color.fromHex(mapColour)
  return running ? RUN_GROUND : hostBackdrop
}
