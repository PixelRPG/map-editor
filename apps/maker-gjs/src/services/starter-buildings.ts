/**
 * The buildings of the starter's sheet as its file has them, for specs: the app reads those of the
 * sheets of a game (`buildingsIn` in the engine). `scripts/roguelike-buildings.mjs` draws them.
 */

import { readFileSync } from 'node:fs'
import { buildingsIn, type SpriteSetData } from '@pixelrpg/engine'

export { planOf } from '@pixelrpg/engine'

const SHEET = '../../games/blank-starter/spritesets/roguelike.json'

export const STARTER_BUILDINGS = buildingsIn(JSON.parse(new TextDecoder().decode(readFileSync(SHEET))) as SpriteSetData)
