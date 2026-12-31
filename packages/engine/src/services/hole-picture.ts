import type { Graphic } from 'excalibur'
import { type PixelRows, pixelPicture } from './pixel-picture.ts'

/**
 * A small hole in the ground, for where a post was pulled out. One tile of 16 px, and low in it, where
 * things stand. A rim of earth lets the ground through and its edge is soft, so it goes with grass, snow and stone.
 */
export const HOLE: PixelRows = {
  rows: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '.....eeeeee.....',
    '...eewwwwwwee...',
    '..ewwmmmmmmwwe..',
    '..ewmkkkkkkmwe..',
    '..ewkkkkkkkkwe..',
    '...eewkkkkwee...',
    '.....eeeeee.....',
    '................',
  ],
  colours: { e: '#2b1a1f40', w: '#64402fd0', m: '#3d2429f0', k: '#1c1017f8' },
}

/** `null` where nothing can be drawn (a host without a canvas). */
export const holePicture = (): Graphic | null => pixelPicture(HOLE)
