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

/** One place in each part of the house. */
export const ROOMS = { hall: [14, 18], west: [4, 17], east: [25, 17], pump: [14, 5] } as const
export type Room = keyof typeof ROOMS
const LAMPS = { west: 'p-lamp-west-off', east: 'p-lamp-east-off' } as const

/** Turn the wheel until the water runs to this side. */
export function waterTo(game: Game, side: 'west' | 'east'): void {
  const wanted = side === 'west' ? 1 : 2
  for (let i = 0; game.here.save()?.world.flags['water-way'] !== wanted; i++) {
    if (i > 2) throw new Error(`the water never runs ${side}`)
    game.talk('p-wheel')
  }
}

/** One wing: in, the guard, the lamp, and out again. */
export function lightTheLamp(game: Game, side: 'west' | 'east'): void {
  waterTo(game, side)
  game.here.beat(side === 'west' ? 'guard-onion' : 'guard-chilli-2')
  game.talk(LAMPS[side])
  game.here.walkTo((x, y) => x === ROOMS.hall[0] && y === ROOMS.hall[1])
}

/** Everything up to the valve. */
export function wakeEverybody(game: Game): void {
  game.take('p-watering-can')
  game.here.beat('guard-chilli')
  lightTheLamp(game, 'west')
  lightTheLamp(game, 'east')
  game.here.beat('guard-cabbage')
}

export const PEAS = ['guard-pea-1', 'guard-pea-2', 'guard-pea-3'] as const

/** All three parts of the last fight; the small King stands there then. */
export function splashTheKing(game: Game): void {
  game.here.beat('big-king')
  for (const pea of PEAS) game.here.beat(pea)
  game.here.beat('wobbly-king')
}

/** From the hall to the square, where the feast begins by itself. */
export async function toTheFeast(game: Game): Promise<void> {
  for (const map of ['glasshouse', 'forest', 'village']) await game.go(map)
}

/** The flags of the five secrets, which the end of the game counts. */
export const SECRETS = ['purse-found', 'ring-danced', 'island-chest', 'tiny-pot-found', 'big-shadow'] as const

/**
 * The whole game by its shortest way, from the first word to the small King who
 * comes along; ends in the hall. `onMap` is called on every map one comes to
 * for the first time, `isSeeker` finds the secrets, too.
 */
export async function playToTheKing(
  game: Game,
  { onMap = async () => {}, isSeeker = false }: { onMap?: () => Promise<void>; isSeeker?: boolean } = {},
): Promise<void> {
  await onMap()
  game.talk('granny', 'yes')
  game.take('lost-spoon')
  game.talk('plum', 'carrot')
  await game.go('kitchen')
  await onMap()
  game.talk('p-flour-chest')
  game.talk('granny')
  await game.go('garden')
  await game.go('village')
  await onMap()
  await seekAndFind(game)
  game.talk('stall-merchant', 'shop-buy-candle')
  for (const room of ['inn', 'bakery', 'town-hall']) {
    await game.go(room)
    await onMap()
    await game.go('village')
  }
  game.talk('p-gate')
  await game.go('forest')
  await onMap()
  if (isSeeker) {
    game.take('p-ring')
    game.take('p-purse')
    game.here.walkTo((x, y) => x === 12 && y === 21)
    game.talk('p-island-chest')
  }
  mendTheBridge(game)
  await openTheGlasshouse(game)
  await onMap()
  game.take('p-watering-can')
  game.here.beat('guard-chilli')
  lightTheLamp(game, 'west')
  if (isSeeker) {
    game.talk('p-tiny-pot')
    game.here.walkTo((x, y) => x === ROOMS.hall[0] && y === ROOMS.hall[1])
  }
  lightTheLamp(game, 'east')
  game.here.beat('guard-cabbage')
  game.talk('p-valve')
  game.talk('p-king-door-2', 'small')
  await game.go('hall')
  await onMap()
  splashTheKing(game)
  if (isSeeker) game.talk('p-shadow-lamp')
}
