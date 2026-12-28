/** The ways through "Runaway Harvest" that more than one spec walks. */

import type { playthrough } from './shipped-game.fixture.ts'

export const GAME = 'harvest'

export type Game = Awaited<ReturnType<typeof playthrough>>

export const HIDDEN = ['p-carrot-tree', 'carrot-barrel', 'p-carrot-house', 'carrot-tub']
export const SEEK_DONE = {
  'hide-and-seek': 'done',
  'carrot-tree': 'done',
  'carrot-barrel': 'done',
  'carrot-house': 'done',
  'carrot-tub': 'done',
}
export const PAY = 10

/** The cake, by the shortest way; ends in the garden. */
export async function bakeTheCake(game: Game): Promise<void> {
  game.talk('granny', 'yes')
  game.take('lost-spoon')
  game.talk('plum', 'carrot')
  await game.go('kitchen')
  game.talk('p-flour-chest')
  game.talk('granny')
  await game.go('garden')
}

/** The coins of the mayor; ends on the square. */
export async function seekAndFind(game: Game): Promise<void> {
  if (game.mapId !== 'village') await game.go('village')
  for (const place of HIDDEN) game.talk(place)
  game.talk('mayor')
}
