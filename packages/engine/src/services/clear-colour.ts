import { Color } from 'excalibur'

/**
 * What shows where a map has no tile. A colour the map declares always wins.
 * Without one the editor shows the host's own backdrop, which follows the app
 * theme and may be light; a running game is black there, whatever the theme.
 */
export function clearColour(mapColour: string | null, running: boolean, hostBackdrop: Color): Color {
  if (mapColour) return Color.fromHex(mapColour)
  return running ? Color.Black : hostBackdrop
}
