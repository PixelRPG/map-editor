import { readFileSync } from 'node:fs'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

/** The suites run in the folder of their package. */
const read = (file: string): unknown => JSON.parse(readFileSync(`../../games/${file}`, 'utf8'))

/** The games that come with the app, each with all its maps. */
export const SHIPPED_GAMES = ['blank-starter', 'harvest'].map((name) => {
  const project = read(`${name}/game-project.json`) as GameProjectData
  return { name, project, maps: project.maps.map(({ path }) => read(`${name}/${path}`) as MapData) }
})
