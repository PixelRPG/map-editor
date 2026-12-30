import type { Graphic } from 'excalibur'
import { pixelPicture } from './pixel-picture.ts'

/** The pictures of a mark: a ring that breathes, and a cross for "nobody gets there". */
export type WayMarkPicture = 'wide' | 'narrow' | 'no'

/** In map pixels, like what lies around it. `#` is light, `o` its dark edge. */
const PICTURES: Readonly<Record<WayMarkPicture, readonly string[]>> = {
  wide: [
    '....oooooo....',
    '..oo######oo..',
    '.o##......##o.',
    'o##........##o',
    'o#..........#o',
    'o#..........#o',
    'o##........##o',
    '.o##......##o.',
    '..oo######oo..',
    '....oooooo....',
  ],
  narrow: [
    '..............',
    '....oooooo....',
    '...o######o...',
    '..o##....##o..',
    '..o#......#o..',
    '..o#......#o..',
    '..o##....##o..',
    '...o######o...',
    '....oooooo....',
    '..............',
  ],
  no: [
    '.oo....oo.',
    'o##o..o##o',
    'o###oo###o',
    '.o######o.',
    '..o####o..',
    '..o####o..',
    '.o######o.',
    'o###oo###o',
    'o##o..o##o',
    '.oo....oo.',
  ],
}
/** The pair of the streak of a swing: seen on snow and in a cave. */
const COLOURS: Readonly<Record<string, string>> = { '#': '#ffffff', o: '#1d1a33' }

/** `null` where nothing can be drawn (a host without a canvas). */
export function wayMarkGraphic(picture: WayMarkPicture): Graphic | null {
  return pixelPicture({ rows: PICTURES[picture], colours: COLOURS })
}
