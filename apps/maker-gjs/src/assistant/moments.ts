import type { SaveFile } from '@pixelrpg/engine'

import { NumberedFiles } from './numbered-files.ts'

/** A save keeps the things of everybody who ever played, and so does not say how many play now. */
export type KeptMoment = SaveFile & { readonly players?: number }

/** Where plays of the assistant ended, to go on from there. They are beside the game and no saves of a player. */
export class Moments extends NumberedFiles<KeptMoment> {
  protected readonly letter = 'm'
  protected readonly kind = { name: 'moment', madeBy: '"play"' }
}
