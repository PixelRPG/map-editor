import type { HeadSign } from '../types/data/ActionData.ts'
import type { PixelRows } from './pixel-picture.ts'

const EDGE = '#1d1a33'

/**
 * The signs every game has. Each has a dark line around something light, so it is
 * seen on grass as on snow, and by its shape alone, whatever colours somebody sees.
 */
export const SIGN_PICTURES: Readonly<Record<Exclude<HeadSign, 'own'>, PixelRows>> = {
  heart: {
    rows: [
      '.ooo...ooo.',
      'o###o.o###o',
      'o#ww#o####o',
      'o#w#######o',
      'o#########o',
      '.o#######o.',
      '..o#####o..',
      '...o###o...',
      '....o#o....',
      '.....o.....',
    ],
    colours: { '#': '#ff5a6e', w: '#ffd9dc', o: EDGE },
  },
  note: {
    rows: [
      '...ooooooo.',
      '...o#####o.',
      '...o#####o.',
      '...o#ooo#o.',
      '...o#o.o#o.',
      '...o#o.o#o.',
      '.ooo#ooo#o.',
      'o####o###o.',
      'o####o###o.',
      '.oooo.ooo..',
    ],
    colours: { '#': '#ffe27a', o: EDGE },
  },
  exclamation: {
    rows: ['.ooo.', 'o###o', 'o###o', 'o###o', 'o###o', '.o#o.', '.ooo.', 'o###o', 'o###o', '.ooo.'],
    colours: { '#': '#ffd84a', o: EDGE },
  },
  question: {
    rows: [
      '.ooooo..',
      'o#####o.',
      'o##oo##o',
      '.oo.o##o',
      '..oo##o.',
      '..o##o..',
      '..oooo..',
      '..o##o..',
      '..o##o..',
      '...oo...',
    ],
    colours: { '#': '#ffffff', o: EDGE },
  },
  bubble: {
    rows: [
      '.........oo.',
      '..ooooo.o#wo',
      '.o##ww#oo##o',
      'o#ww###bo.oo',
      'o#w####bo...',
      'o######bo...',
      'o#####bbo...',
      '.o##bbbo....',
      '..ooooo.....',
    ],
    colours: { '#': '#bfeaff', b: '#7cc4ee', w: '#ffffff', o: EDGE },
  },
}
