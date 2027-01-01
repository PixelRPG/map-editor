import { type HouseLook, rampsOf } from '@pixelrpg/drawing'

import type { LooksHost } from './looks-in-work.ts'

/** Looks called by their parts, as "roof blue", for a game with the usual colours. */
export const looksHost = (mapsInLook: LooksHost['mapsInLook'] = () => []): LooksHost => ({
  ramps: rampsOf(new Map()),
  nameOf: (look: HouseLook) => Object.entries(look).flat().join(' '),
  words: { name: 'Colour', drawn: 'Drawn' },
  mapsInLook,
})
