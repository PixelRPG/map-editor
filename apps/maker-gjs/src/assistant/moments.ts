import type { SaveFile } from '@pixelrpg/engine'

import { NumberedFiles } from './numbered-files.ts'

/** Where plays of the assistant ended, to go on from there. They are beside the game and no saves of a player. */
export class Moments extends NumberedFiles<SaveFile> {
  protected readonly letter = 'm'
  protected readonly kind = { name: 'moment', madeBy: '"play"' }
}
