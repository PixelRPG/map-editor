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

export const PLANKS = ['log', 'hollow', 'islet'] as const

/** The way through the forest, from the beetle to the whole bridge. */
export function mendTheBridge(game: Game): void {
  game.talk('forest-beetle', 'yes')
  for (const plank of PLANKS) game.talk(`p-plank-${plank}`)
  game.talk('p-mend-1')
}

/** From the first word of the game to the whole bridge and the owl; ends in the forest. */
export async function crossTheForest(game: Game): Promise<void> {
  await bakeTheCake(game)
  await seekAndFind(game)
  game.talk('stall-merchant', 'shop-buy-candle')
  game.talk('p-gate')
  await game.go('forest')
  mendTheBridge(game)
}

/** The nail of the beetle for the key of the owl, and through the gate. */
export async function openTheGlasshouse(game: Game): Promise<void> {
  game.talk('owl')
  if (!game.here.bag()?.['shiny-nail']) game.take('p-nail')
  game.talk('owl', 'yes')
  game.talk('p-glass-gate-1')
  await game.go('glasshouse')
}
