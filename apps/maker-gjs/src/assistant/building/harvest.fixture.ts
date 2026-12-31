import { readFileSync } from 'node:fs'
import { GameProjectFormat, MapFormat } from '@pixelrpg/engine'

import type { GameFacts } from '../game-facts.ts'

const FOLDER = '../../games/harvest'

/** The harvest as it is in its files. */
export function harvestFacts(): GameFacts {
  const file = (path: string) => readFileSync(`${FOLDER}/${path}`, 'utf8')
  const data = GameProjectFormat.open(file('game-project.json'))
  return { data, maps: data.maps.map(({ path }) => MapFormat.open(file(path))) }
}
